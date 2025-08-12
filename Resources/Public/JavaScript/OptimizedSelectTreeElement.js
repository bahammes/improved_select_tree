/**
 * Optimized Select Tree Element with Search functionality
 * High-performance tree component for handling 1000+ elements
 * Compatible with TYPO3 lazy loading system
 */

import DocumentService from '@typo3/core/document-service.js';
import FormEngine from '@typo3/backend/form-engine.js';
import "@typo3/backend/element/icon-element.js";
import {lll as a} from "@typo3/core/lit-helper.js";

class OptimizedSelectTreeElement {
    constructor(treeWrapperId, fieldId, callback, onFieldChangeItems) {
        this.onFieldChangeItems = onFieldChangeItems;

        this.recordField = null;
        this.tree = null;
        this.searchInput = null;

        // Core tree properties
        this.expandedNodes = new Set();
        this.searchTimeout = null;
        this.searchTerm = '';
        this.tagsUpdateTimeout = null;

        // Performance optimization
        this.renderQueue = new Set();
        this.updateScheduled = false;
        this.searchCache = new Map(); // Cache for search results
        this.nodeMatchCache = new Map(); // Cache for node matching results
        this.visibleNodes = new Set(); // Track visible nodes for virtualization
        this.memoizedResults = new Map(); // Memoize expensive function results
        this.cacheCleanupInterval = null; // Interval for cache cleanup

        // TYPO3 tree data
        this.treeData = new Map();

        // Check for legacy callback parameter
        if (callback instanceof Function) {
            throw new Error('Function `callback` is not supported anymore since TYPO3 v12.0');
        }

        DocumentService.ready().then(() => {
            this.initialize(treeWrapperId, fieldId);
        });
    }

    initialize(treeWrapperId, fieldId) {
        this.recordField = document.getElementById(fieldId);
        const treeWrapper = document.getElementById(treeWrapperId);

        if (!treeWrapper || !this.recordField) {
            console.error('Tree wrapper or record field not found:', treeWrapperId, fieldId);
            return;
        }

        // Create tags container before tree wrapper
        this.createTagsContainer(treeWrapper);
        // Create tree toolbar
        if (this.recordField.dataset.treeShowToolbar === '1') {
            this.createTreeToolbar(treeWrapper);
        }

        // Create vanilla HTML tree container instead of TYPO3 custom element
        this.tree = document.createElement('div');
        this.tree.className = 'ba-tree-wrapper ba-optimized-tree';

        // Create tree content container
        this.treeContent = document.createElement('div');
        this.treeContent.className = 'ba-tree-content';

        // Add loading indicator until data is loaded
        this.treeContent.innerHTML = '<div class="nodes-loader"><div class="nodes-loader-inner"><typo3-backend-icon identifier="spinner-circle" size="medium"></typo3-backend-icon></div></div>';

        this.tree.appendChild(this.treeContent);

        // Set up TYPO3 tree configuration for data loading
        this.treeSetup = {
            id: treeWrapperId,
            dataUrl: this.generateRequestUrl(),
            readOnlyMode: parseInt(this.recordField.dataset.readOnly, 10) === 1,
            input: this.recordField,
            exclusiveNodesIdentifiers: this.recordField.dataset.treeExclusiveKeys,
            validation: JSON.parse(this.recordField.dataset.formengineValidationRules || '[{}]')[0],
            expandUpToLevel: this.recordField.dataset.treeExpandUpToLevel,
            unselectableElements: []
        };

        // Append tree to wrapper
        treeWrapper.appendChild(this.tree);

        // Set up periodic cache cleanup to prevent memory leaks
        this.cacheCleanupInterval = setInterval(() => {
            this.cleanupMemoizationCache();
        }, 30000); // Clean up every 30 seconds

        // Load initial tree data via AJAX
        this.loadTreeData();
    }

    createTagsContainer(treeWrapper) {
        // Create tags container for selected items (before tree wrapper)
        this.tagsContainer = document.createElement('div');
        this.tagsContainer.className = 'selected-tags-container mb-2';
        this.tagsContainer.style.display = 'none'; // Hidden initially

        // Insert tags container before the tree wrapper element
        treeWrapper.parentNode.insertBefore(this.tagsContainer, treeWrapper);
    }

    createTreeToolbar(treeWrapper) {
        // Create the tree toolbar container
        const searchContainer = document.createElement('div');
        searchContainer.className = 'tree-toolbar btn-toolbar';

        // Create the toolbar row with search and buttons
        const toolbarRow = document.createElement('div');
        toolbarRow.className = 'd-flex gap-2 align-items-center';

        // Wrap search input in input group with icon
        const inputGroup = document.createElement('div');
        inputGroup.className = 'input-group flex-grow-1';

        const inputGroupIcon = document.createElement('span');
        inputGroupIcon.className = 'input-group-text input-group-icon filter';
        inputGroupIcon.innerHTML = '<typo3-backend-icon identifier="actions-filter" size="small"></typo3-backend-icon>';

        this.searchInput = document.createElement('input');
        this.searchInput.type = 'text';
        this.searchInput.placeholder = a("tcatree.findItem");
        this.searchInput.className = 'form-control ba-tree-search-input';

        // Debounced search with preventDefault
        this.searchInput.addEventListener('input', (e) => {
            e.preventDefault();
            e.stopPropagation();
            clearTimeout(this.searchTimeout);
            this.searchTimeout = setTimeout(() => {
                this.performSearch(e.target.value);
            }, 300);
        });

        inputGroup.appendChild(inputGroupIcon);
        inputGroup.appendChild(this.searchInput);

        // Create expand/collapse buttons
        const buttonGroup = document.createElement('div');
        buttonGroup.className = 'btn-group';

        const expandAllBtn = document.createElement('button');
        expandAllBtn.type = 'button';
        expandAllBtn.className = 'btn btn-default expand-all-btn';
        expandAllBtn.title = a("tcatree.expandAll");
        expandAllBtn.innerHTML = '<typo3-backend-icon identifier="apps-pagetree-category-expand-all" size="small"></typo3-backend-icon>';
        expandAllBtn.addEventListener('click', (e) => {
            e.preventDefault();
            this.expandAll();
        });

        const collapseAllBtn = document.createElement('button');
        collapseAllBtn.type = 'button';
        collapseAllBtn.className = 'btn btn-default collapse-all-btn';
        collapseAllBtn.title = a("tcatree.collapseAll");
        collapseAllBtn.innerHTML = '<typo3-backend-icon identifier="apps-pagetree-category-collapse-all" size="small"></typo3-backend-icon>';
        collapseAllBtn.addEventListener('click', (e) => {
            e.preventDefault();
            this.collapseAll();
        });

        buttonGroup.appendChild(expandAllBtn);
        buttonGroup.appendChild(collapseAllBtn);

        // Add components to toolbar row
        toolbarRow.appendChild(inputGroup);
        toolbarRow.appendChild(buttonGroup);

        searchContainer.appendChild(toolbarRow);

        // Insert toolbar before tree wrapper (after tags container)
        treeWrapper.parentNode.insertBefore(searchContainer, treeWrapper);
    }

    generateRequestUrl() {
        const params = {
            tableName: this.recordField.dataset.tablename,
            fieldName: this.recordField.dataset.fieldname,
            uid: this.recordField.dataset.uid,
            defaultValues: this.recordField.dataset.defaultvalues,
            overrideValues: this.recordField.dataset.overridevalues,
            recordTypeValue: this.recordField.dataset.recordtypevalue,
            dataStructureIdentifier: this.recordField.dataset.datastructureidentifier,
            flexFormSheetName: this.recordField.dataset.flexformsheetname,
            flexFormFieldName: this.recordField.dataset.flexformfieldname,
            flexFormContainerName: this.recordField.dataset.flexformcontainername,
            flexFormContainerIdentifier: this.recordField.dataset.flexformcontaineridentifier,
            flexFormContainerFieldName: this.recordField.dataset.flexformcontainerfieldname,
            flexFormSectionContainerIsNew: this.recordField.dataset.flexformsectioncontainerisnew,
            command: this.recordField.dataset.command
        };

        return TYPO3.settings.ajaxUrls.record_tree_data + '&' + new URLSearchParams(params).toString();
    }

    // Load tree data via AJAX (replacing TYPO3 custom element functionality)
    async loadTreeData() {
        try {
            const response = await fetch(this.treeSetup.dataUrl);
            if (!response.ok) {
                console.error(`Error loading tree data. HTTP error! status: ${response.status}`);
                this.treeContent.innerHTML = '<p>Error loading the tree data</p>';
                return;
            }

            const data = await response.json();

            // Process the data - data is directly an array of tree nodes
            if (Array.isArray(data) && data.length > 0) {
                this.processTreeData(data);
                this.renderTree();

                // Update tags display after data is loaded and processed
                this.performTagsUpdate();
            } else {
                console.warn('No tree data received or data is not an array:', data);
                this.treeContent.innerHTML = '<p>No Tree data available</p>';
            }
        } catch (error) {
            console.error('Error loading tree data:', error);
            this.treeContent.innerHTML = '<p>Error loading the tree data</p>';
        }
    }

    // Process raw tree data from TYPO3
    processTreeData(nodes) {
        this.treeData.clear();

        // Initialize nodeElements Map if not exists
        if (!this.nodeElements) {
            this.nodeElements = new Map();
        }

        nodes.forEach((node, index) => {
            // Normalize node data - use TYPO3 structure
            const normalizedNode = {
                identifier: node.identifier,
                name: node.name,
                depth: node.depth || 0,
                expanded: false, // Start collapsed
                checked: node.checked || false,
                selectable: node.selectable !== false,
                hasChildren: node.hasChildren || false,
                children: [], // Will be populated by building hierarchy
                parentIdentifier: null, // Will be determined by depth analysis
                icon: node.icon || '',
                hidden: false,
                indeterminate: false,
                originalIndex: index
            };

            this.treeData.set(normalizedNode.identifier, normalizedNode);
        });

        // Build parent-child relationships based on depth and order
        this.buildHierarchyFromDepth();

        // Expand initial levels based on TYPO3 configuration
        this.expandInitialLevels();

        // Update parent checkbox states based on initially selected children
        this.updateAllParentStates();
    }

    // Build hierarchical structure based on depth levels and element order
    buildHierarchyFromDepth() {
        const sortedNodes = Array.from(this.treeData.values())
            .sort((a, b) => a.originalIndex - b.originalIndex);

        const nodeStack = []; // Stack to track parent nodes at each depth level

        sortedNodes.forEach(node => {
            const currentDepth = node.depth;

            // Adjust stack to current depth
            while (nodeStack.length > currentDepth) {
                nodeStack.pop();
            }

            // Set parent if we have one
            if (nodeStack.length > 0) {
                const parent = nodeStack[nodeStack.length - 1];
                node.parentIdentifier = parent.identifier;
                parent.children.push(node.identifier);
                parent.hasChildren = true; // Ensure parent is marked as having children
            }

            // Push current node to stack
            nodeStack[currentDepth] = node;
        });
    }

    // Expand initial levels based on TYPO3 expandUpToLevel setting
    expandInitialLevels() {
        const expandUpToLevel = parseInt(this.recordField?.dataset?.treeExpandUpToLevel || '1');

        this.treeData.forEach((node, nodeId) => {
            if (node.depth < expandUpToLevel) {
                this.expandedNodes.add(nodeId);
                node.expanded = true;
            }
        });
    }

    // Render the tree structure with virtualization for large trees
    renderTree() {
        if (!this.treeContent) {
            console.error('Tree content container not found');
            return;
        }

        // Clear visible nodes tracking
        this.visibleNodes.clear();

        // Store previous scroll position
        const scrollTop = this.treeContent.scrollTop;

        // Check if we need a full re-render or can do a partial update
        const needsFullRerender = !this.treeContent.children.length ||
                                 this.searchTerm !== this._lastSearchTerm;

        // Store current search term for comparison in next render
        this._lastSearchTerm = this.searchTerm;

        if (needsFullRerender) {
            // Full re-render needed
            this.treeContent.innerHTML = '';

            // Get root nodes (depth = 0 or nodes without parents)
            const rootNodes = Array.from(this.treeData.values())
                .filter(node => node.depth === 0 || !node.parentIdentifier)
                .sort((a, b) => a.originalIndex - b.originalIndex);

            if (rootNodes.length === 0) {
                this.treeContent.innerHTML = '<p>Keine Tree-Daten gefunden</p>';
                return;
            }

            // Create virtualization container
            this.virtualContainer = document.createElement('div');
            this.virtualContainer.className = 'ba-virtual-container';
            this.treeContent.appendChild(this.virtualContainer);

            // Render visible nodes with virtualization
            this.renderVisibleNodes(rootNodes);

            // Add scroll event listener for virtualization
            if (!this._hasScrollListener) {
                this.treeContent.addEventListener('scroll', this.handleTreeScroll.bind(this));
                this._hasScrollListener = true;
            }
        } else {
            // Partial update - only update changed nodes
            this.updateChangedNodes();
        }

        // Restore scroll position
        this.treeContent.scrollTop = scrollTop;

        // Update checkbox states after rendering
        this.scheduleBatchUpdate(() => {
            this.updateCheckboxStates();
            this.observeTreeNodes();
        });
    }

    // Handle tree scrolling for virtualization
    handleTreeScroll() {
        if (this.scrollTimeout) {
            clearTimeout(this.scrollTimeout);
        }

        // Debounce scroll events
        this.scrollTimeout = setTimeout(() => {
            this.scheduleBatchUpdate(() => {
                this.updateVisibleNodes();
            });
        }, 100);
    }

    // Render only the nodes that should be visible
    renderVisibleNodes(nodes) {
        // Limit the number of nodes to render for performance
        const nodesToRender = nodes.slice(0, Math.min(nodes.length, 100));

        // Render nodes that pass the search filter
        nodesToRender.forEach(node => {
            if (!this.searchTerm || this.isNodeMatchingSearch(node) || this.hasMatchingChildren(node)) {
                this.renderNode(node, this.virtualContainer, node.depth);
                this.visibleNodes.add(node.identifier);
            }
        });

        // If we have more than 100 nodes, add a "load more" button
        if (nodes.length > 100) {
            const loadMoreBtn = document.createElement('button');
            loadMoreBtn.className = 'btn btn-default load-more-btn mt-2';
            loadMoreBtn.textContent = `Load more (${nodes.length - 100} remaining)`;
            loadMoreBtn.addEventListener('click', () => {
                this.loadMoreNodes(nodes, 100);
            });
            this.virtualContainer.appendChild(loadMoreBtn);
        }
    }

    // Load more nodes when the "load more" button is clicked
    loadMoreNodes(allNodes, startIndex) {
        // Remove the "load more" button
        const loadMoreBtn = this.virtualContainer.querySelector('.load-more-btn');
        if (loadMoreBtn) {
            loadMoreBtn.remove();
        }

        // Get the next batch of nodes
        const nextBatch = allNodes.slice(startIndex, startIndex + 100);

        // Render the next batch
        nextBatch.forEach(node => {
            if (!this.searchTerm || this.isNodeMatchingSearch(node) || this.hasMatchingChildren(node)) {
                this.renderNode(node, this.virtualContainer, node.depth);
                this.visibleNodes.add(node.identifier);
            }
        });

        // If we have more nodes, add another "load more" button
        if (startIndex + 100 < allNodes.length) {
            const newLoadMoreBtn = document.createElement('button');
            newLoadMoreBtn.className = 'btn btn-default load-more-btn mt-2';
            newLoadMoreBtn.textContent = `Load more (${allNodes.length - (startIndex + 100)} remaining)`;
            newLoadMoreBtn.addEventListener('click', () => {
                this.loadMoreNodes(allNodes, startIndex + 100);
            });
            this.virtualContainer.appendChild(newLoadMoreBtn);
        }
    }

    // Update only the nodes that have changed
    updateChangedNodes() {
        // Get all nodes that need updating
        const nodesToUpdate = Array.from(this.nodeElements.entries())
            .filter(([nodeId, element]) => {
                const node = this.treeData.get(nodeId);
                return node && (
                    // Node checkbox state changed
                    (element.querySelector('.ba-tree-checkbox')?.checked !== node.checked) ||
                    // Node expansion state changed
                    (element.querySelector('.ba-tree-toggle')?.innerHTML === '▼') !== this.expandedNodes.has(nodeId)
                );
            });

        // Update each changed node
        nodesToUpdate.forEach(([nodeId, element]) => {
            const node = this.treeData.get(nodeId);
            if (!node) return;

            // Update checkbox state
            const checkbox = element.querySelector('.ba-tree-checkbox');
            if (checkbox) {
                checkbox.checked = node.checked;
                checkbox.indeterminate = node.indeterminate;
            }

            // Update toggle button
            const toggleBtn = element.querySelector('.ba-tree-toggle');
            if (toggleBtn) {
                toggleBtn.innerHTML = this.expandedNodes.has(nodeId) ? '▼' : '▶';
            }

            // Update children visibility
            this.updateChildrenVisibility(node);
        });
    }

    // Update which children are visible based on parent expansion state
    updateChildrenVisibility(node) {
        if (!node || !node.children || node.children.length === 0) return;

        const isExpanded = this.expandedNodes.has(node.identifier);
        const childContainer = this.virtualContainer.querySelector(`[data-ba-parent-id="${node.identifier}"]`);

        if (!childContainer) {
            // If child container doesn't exist and parent is expanded, create it
            if (isExpanded) {
                const parentElement = this.nodeElements.get(node.identifier);
                if (parentElement) {
                    const newChildContainer = document.createElement('div');
                    newChildContainer.className = 'ba-tree-children';
                    newChildContainer.dataset.baParentId = node.identifier;

                    // Sort children by their original index to maintain order
                    const sortedChildren = node.children
                        .map(childId => this.treeData.get(childId))
                        .filter(Boolean)
                        .sort((a, b) => a.originalIndex - b.originalIndex);

                    // Render children
                    sortedChildren.forEach(childNode => {
                        if (!this.searchTerm || this.isNodeMatchingSearch(childNode) || this.hasMatchingChildren(childNode)) {
                            this.renderNode(childNode, newChildContainer, childNode.depth);
                            this.visibleNodes.add(childNode.identifier);
                        }
                    });

                    if (newChildContainer.children.length > 0) {
                        // Insert after the parent node
                        parentElement.after(newChildContainer);
                    }
                }
            }
        } else {
            // If child container exists, update its visibility
            childContainer.style.display = isExpanded ? 'block' : 'none';
        }
    }

    // Update which nodes are visible based on scroll position
    updateVisibleNodes() {
        // This method would implement more advanced virtualization
        // For now, we're using the simpler approach with "load more" button
    }

    // Perform search on the tree
    performSearch(searchTerm) {
        // Normalize and trim search term
        searchTerm = (searchTerm || '').toLowerCase().trim();

        // If search term is empty, reset search
        if (!searchTerm) {
            this.searchTerm = '';
            this.nodeMatchCache.clear();
            this.searchCache.clear();

            // Re-render tree without search filtering
            this.scheduleBatchUpdate(() => {
                this.renderTree();
            });
            return;
        }

        // If search term hasn't changed, don't re-search
        if (this.searchTerm === searchTerm) {
            return;
        }

        // Update search term
        this.searchTerm = searchTerm;

        // Clear previous search caches
        this.nodeMatchCache.clear();

        // Check if we have cached results for this search term
        if (this.searchCache.has(searchTerm)) {
            // Use cached results
            this.scheduleBatchUpdate(() => {
                this.renderTree();
            });
            return;
        }

        // Build search index if not already built
        if (!this.searchIndex) {
            this.buildSearchIndex();
        }

        // Expand all nodes to show search results
        this.expandAll();

        // Re-render tree with search filtering
        this.scheduleBatchUpdate(() => {
            this.renderTree();
        });
    }

    // Build search index for faster searching
    buildSearchIndex() {
        this.searchIndex = new Map();

        // Index all nodes by their name for faster searching
        this.treeData.forEach((node, nodeId) => {
            const lowerName = node.name.toLowerCase();
            this.searchIndex.set(nodeId, lowerName);
        });
    }

    // Check if a node matches the search term
    isNodeMatchingSearch(node) {
        if (!this.searchTerm) return true;

        // Check cache first
        const cacheKey = `${node.identifier}:${this.searchTerm}`;
        if (this.nodeMatchCache.has(cacheKey)) {
            return this.nodeMatchCache.get(cacheKey);
        }

        // Get node name from search index or directly from node
        const nodeName = this.searchIndex?.get(node.identifier) || node.name.toLowerCase();
        const matches = nodeName.includes(this.searchTerm.toLowerCase());

        // Cache result
        this.nodeMatchCache.set(cacheKey, matches);

        return matches;
    }

    // Highlight search term in node label
    highlightSearchTerm(labelElement, text, searchTerm) {
        if (!searchTerm || !text) return;

        const lowerText = text.toLowerCase();
        const lowerSearchTerm = searchTerm.toLowerCase();

        // If search term not found in text, return
        if (!lowerText.includes(lowerSearchTerm)) {
            return;
        }

        // Clear existing content
        labelElement.innerHTML = '';

        // Find all occurrences of search term
        let lastIndex = 0;
        let index = lowerText.indexOf(lowerSearchTerm);

        while (index !== -1) {
            // Add text before match
            if (index > lastIndex) {
                labelElement.appendChild(document.createTextNode(
                    text.substring(lastIndex, index)
                ));
            }

            // Add highlighted match
            const highlight = document.createElement('span');
            highlight.className = 'search-highlight';
            highlight.style.backgroundColor = '#ffff00';
            highlight.style.color = '#000';
            highlight.style.fontWeight = 'bold';
            highlight.textContent = text.substring(index, index + searchTerm.length);
            labelElement.appendChild(highlight);

            // Update indices
            lastIndex = index + searchTerm.length;
            index = lowerText.indexOf(lowerSearchTerm, lastIndex);
        }

        // Add remaining text
        if (lastIndex < text.length) {
            labelElement.appendChild(document.createTextNode(
                text.substring(lastIndex)
            ));
        }
    }

    // Check if node has children that match search - optimized with caching
    hasMatchingChildren(node) {
        if (!this.searchTerm) return true;

        // Check cache first
        const cacheKey = `children:${node.identifier}:${this.searchTerm}`;
        if (this.nodeMatchCache.has(cacheKey)) {
            return this.nodeMatchCache.get(cacheKey);
        }

        // Check if any children match
        const hasMatch = node.children.some(childId => {
            const child = this.treeData.get(childId);
            return child && (this.isNodeMatchingSearch(child) || this.hasMatchingChildren(child));
        });

        // Cache result
        this.nodeMatchCache.set(cacheKey, hasMatch);

        return hasMatch;
    }

    // Render a single node and its children
    renderNode(node, container, level) {
        // Skip if searching and this node and its children don't match
        if (this.searchTerm && !this.isNodeMatchingSearch(node) && !this.hasMatchingChildren(node)) {
            return;
        }

        const nodeElement = document.createElement('div');
        nodeElement.className = 'ba-tree-node';
        nodeElement.dataset.baNodeId = node.identifier;
        nodeElement.dataset.baLevel = level;

        // Toggle button for expandable nodes
        if (node.hasChildren && node.children.length > 0) {
            const toggleBtn = document.createElement('button');
            toggleBtn.type = 'button';
            toggleBtn.className = 'ba-tree-toggle';
            toggleBtn.innerHTML = this.expandedNodes.has(node.identifier) ? '▼' : '▶';

            toggleBtn.addEventListener('click', (e) => {
                e.preventDefault();
                e.stopPropagation();
                this.handleToggleClick(node.identifier);
            });

            nodeElement.appendChild(toggleBtn);
        } else {
            // Spacer for non-expandable nodes
            const spacer = document.createElement('span');
            spacer.className = 'spacer';
            nodeElement.appendChild(spacer);
        }

        // Checkbox
        if (node.selectable) {
            const checkbox = document.createElement('input');
            checkbox.type = 'checkbox';
            checkbox.checked = node.checked;
            checkbox.className = 'ba-tree-checkbox';

            checkbox.addEventListener('change', (e) => {
                e.preventDefault();
                e.stopPropagation();
                this.handleCheckboxClick(node.identifier, e.target.checked);
            });

            nodeElement.appendChild(checkbox);
        }

        // Icon (if available)
        if (node.icon) {
            const icon = document.createElement('span');
            icon.className = 'ba-tree-icon';
            icon.innerHTML = `
        <span class="node-icon">
          <typo3-backend-icon
            identifier="${node.icon}"
            size="small"
          ></typo3-backend-icon>
        </span>
        `;
            nodeElement.appendChild(icon);
        }

        // Label
        const label = document.createElement('span');
        label.className = 'ba-tree-label';
        label.textContent = node.name;

        // Add click handler to label to trigger checkbox
        if (node.selectable) {
            label.style.cursor = 'pointer';
            label.addEventListener('click', (e) => {
                e.preventDefault();
                e.stopPropagation();
                this.handleCheckboxClick(node.identifier, !node.checked);
            });
        }

        // Highlight search terms
        if (this.searchTerm && node.name.toLowerCase().includes(this.searchTerm.toLowerCase())) {
            this.highlightSearchTerm(label, node.name, this.searchTerm);
        }

        nodeElement.appendChild(label);
        container.appendChild(nodeElement);

        // Store reference for performance optimizations
        this.nodeElements.set(node.identifier, nodeElement);

        // Render children if expanded
        if (this.expandedNodes.has(node.identifier) && node.children.length > 0) {
            const childContainer = document.createElement('div');
            childContainer.className = 'ba-tree-children';
            childContainer.dataset.baParentId = node.identifier;

            // Sort children by their original index to maintain order
            const sortedChildren = node.children
                .map(childId => this.treeData.get(childId))
                .filter(Boolean)
                .sort((a, b) => a.originalIndex - b.originalIndex);

            sortedChildren.forEach(childNode => {
                this.renderNode(childNode, childContainer, childNode.depth);
            });

            if (childContainer.children.length > 0) {
                container.appendChild(childContainer);
            }
        }
    }

    // Separate handler methods to avoid conflicts
    handleToggleClick(nodeId) {

        if (this.expandedNodes.has(nodeId)) {
            this.expandedNodes.delete(nodeId);
        } else {
            this.expandedNodes.add(nodeId);
        }

        // Re-render tree efficiently
        this.scheduleBatchUpdate(() => {
            this.renderTree();
        });
    }

    handleCheckboxClick(nodeId, checked) {
        const node = this.treeData.get(nodeId);
        if (!node) return;

        // Update the clicked checkbox
        node.checked = checked;

        // Update parent checkboxes to show indeterminate state
        this.updateParentCheckboxes(nodeId);

        // Update tags display
        this.updateSelectedTags();

        // Update hidden field
        this.updateHiddenField();

        // Trigger change events
        this.triggerFieldChange();

        // Update visual states
        this.updateCheckboxStates();
    }

    // Update all checkbox visual states
    updateCheckboxStates() {
        this.treeData.forEach((node, nodeId) => {
            const nodeElement = this.nodeElements.get(nodeId);
            if (nodeElement) {
                const checkbox = nodeElement.querySelector('.ba-tree-checkbox');
                if (checkbox) {
                    checkbox.checked = node.checked;
                    checkbox.indeterminate = node.indeterminate;
                }
            }
        });
    }

    // Update children checkboxes recursively
    updateChildrenCheckboxes(nodeId, checked) {
        const node = this.treeData.get(nodeId);
        if (!node || !node.children) return;

        node.children.forEach(childId => {
            const child = this.treeData.get(childId);
            if (child && child.selectable) {
                child.checked = checked;
                this.updateChildrenCheckboxes(childId, checked);
            }
        });
    }

    // Update parent checkboxes based on children state - optimized with memoization
    updateParentCheckboxes(nodeId) {
        const node = this.treeData.get(nodeId);
        if (!node || !node.parentIdentifier) return;

        const parent = this.treeData.get(node.parentIdentifier);
        if (!parent) return;

        // Use memoization to avoid redundant calculations
        const memoKey = `updateParent:${parent.identifier}`;
        if (this.memoizedResults.has(memoKey)) {
            // If we've already calculated this parent's state in this update cycle, skip
            const lastUpdate = this.memoizedResults.get(memoKey);
            if (Date.now() - lastUpdate < 100) { // Only use cache for 100ms
                return;
            }
        }

        // Mark this parent as being updated
        this.memoizedResults.set(memoKey, Date.now());

        // Check all direct children for their states - use cached array if available
        const childrenCacheKey = `children:${parent.identifier}`;
        let children, selectableChildren;

        if (this.memoizedResults.has(childrenCacheKey)) {
            [children, selectableChildren] = this.memoizedResults.get(childrenCacheKey);
        } else {
            children = parent.children.map(id => this.treeData.get(id)).filter(Boolean);
            selectableChildren = children.filter(child => child.selectable);
            this.memoizedResults.set(childrenCacheKey, [children, selectableChildren]);
        }

        if (selectableChildren.length === 0) {
            parent.checked = false;
            parent.indeterminate = false;

            // Schedule parent update instead of recursive call
            this.scheduleBatchUpdate(() => {
                this.updateParentCheckboxes(parent.identifier);
            });
            return;
        }

        let checkedCount = 0;
        let indeterminateCount = 0;
        let hasAnyActiveDescendant = false;

        // Check each child and its descendants - avoid redundant checks
        for (const child of selectableChildren) {
            if (child.checked) {
                checkedCount++;
                hasAnyActiveDescendant = true;
                // Early exit optimization - if we know we'll have indeterminate state
                if (checkedCount > 0 && checkedCount < selectableChildren.length) {
                    hasAnyActiveDescendant = true;
                    break;
                }
            } else if (child.indeterminate) {
                indeterminateCount++;
                hasAnyActiveDescendant = true;
                break; // Early exit - one indeterminate child means parent is indeterminate
            } else {
                // Only check descendants if we need to
                const hasChecked = this.hasCheckedDescendants(child.identifier);
                if (hasChecked) {
                    hasAnyActiveDescendant = true;
                    break; // Early exit - one child with checked descendants means parent is indeterminate
                }
            }
        }

        // Update parent state based on children states
        const oldChecked = parent.checked;
        const oldIndeterminate = parent.indeterminate;

        if (checkedCount === selectableChildren.length && indeterminateCount === 0) {
            // All direct selectable children are checked and none are indeterminate
            parent.checked = true;
            parent.indeterminate = false;
        } else if (hasAnyActiveDescendant) {
            // Some children are checked, indeterminate, or have checked descendants
            parent.checked = false;
            parent.indeterminate = true;
        } else {
            // No children are checked and none have checked descendants
            parent.checked = false;
            parent.indeterminate = false;
        }

        // Only continue up the tree if the state changed
        if (oldChecked !== parent.checked || oldIndeterminate !== parent.indeterminate) {
            // Schedule parent update instead of recursive call
            this.scheduleBatchUpdate(() => {
                this.updateParentCheckboxes(parent.identifier);
            });
        }
    }

    // Check if a node has any checked descendants - optimized with memoization
    hasCheckedDescendants(nodeId) {
        const node = this.treeData.get(nodeId);
        if (!node || !node.children || node.children.length === 0) {
            return false;
        }

        // Use memoization to avoid redundant calculations
        const memoKey = `hasCheckedDesc:${nodeId}`;
        if (this.memoizedResults.has(memoKey)) {
            return this.memoizedResults.get(memoKey);
        }

        // Fast path: if node is checked, all descendants are effectively "checked"
        if (node.checked) {
            this.memoizedResults.set(memoKey, true);
            return true;
        }

        // Fast path: if node is indeterminate, it must have checked descendants
        if (node.indeterminate) {
            this.memoizedResults.set(memoKey, true);
            return true;
        }

        // Check children with early exit optimization
        for (const childId of node.children) {
            const child = this.treeData.get(childId);
            if (child) {
                // If child is selectable and checked, return true
                if (child.selectable && child.checked) {
                    this.memoizedResults.set(memoKey, true);
                    return true;
                }
            }
        }

        // If no immediate children are checked, check descendants with limited recursion
        let hasChecked = false;
        for (const childId of node.children) {
            const child = this.treeData.get(childId);
            if (child && child.children && child.children.length > 0) {
                // Only recurse if the child has children and isn't already checked
                if (!child.checked && !child.indeterminate) {
                    hasChecked = this.hasCheckedDescendants(childId);
                    if (hasChecked) {
                        break;
                    }
                } else if (child.indeterminate) {
                    hasChecked = true;
                    break;
                }
            }
        }

        // Cache the result
        this.memoizedResults.set(memoKey, hasChecked);
        return hasChecked;
    }

    // Update all parent states after initial data load
    updateAllParentStates() {
        // First, reset all parent states to ensure clean calculation
        this.treeData.forEach(node => {
            if (node.hasChildren) {
                node.checked = false;
                node.indeterminate = false;
            }
        });

        // Get all leaf nodes (nodes without children) that are selected
        const selectedLeafNodes = Array.from(this.treeData.values())
            .filter(node => node.checked && node.selectable && (!node.hasChildren || node.children.length === 0));

        // Also include selected parent nodes that have children
        const selectedParentNodes = Array.from(this.treeData.values())
            .filter(node => node.checked && node.selectable && node.hasChildren && node.children.length > 0);

        // Update parent chain for each selected node
        [...selectedLeafNodes, ...selectedParentNodes].forEach(node => {
            this.updateParentChainToRoot(node.identifier);
        });

        // Second pass: ensure all parent states are correctly calculated bottom-up
        this.recalculateAllParentStates();
    }

    // Recalculate all parent states bottom-up (from deepest to shallowest)
    recalculateAllParentStates() {
        // Get all parent nodes sorted by depth (deepest first)
        const parentNodes = Array.from(this.treeData.values())
            .filter(node => node.hasChildren && node.children.length > 0)
            .sort((a, b) => b.depth - a.depth); // Sort by depth descending

        parentNodes.forEach(parent => {
            this.calculateParentState(parent);
        });
    }

    // Calculate parent state based on children states
    calculateParentState(parent) {
        if (!parent.children || parent.children.length === 0) return;

        const children = parent.children.map(id => this.treeData.get(id)).filter(Boolean);
        const selectableChildren = children.filter(child => child.selectable);

        if (selectableChildren.length === 0) {
            parent.checked = false;
            parent.indeterminate = false;
            return;
        }

        const checkedChildren = selectableChildren.filter(child => child.checked);
        const indeterminateChildren = selectableChildren.filter(child => child.indeterminate);

        // If all selectable children are checked and none are indeterminate
        if (checkedChildren.length === selectableChildren.length && indeterminateChildren.length === 0) {
            parent.checked = true;
            parent.indeterminate = false;
        }
        // If no children are checked and none are indeterminate
        else if (checkedChildren.length === 0 && indeterminateChildren.length === 0) {
            parent.checked = false;
            parent.indeterminate = false;
        }
        // Mixed state or any child is indeterminate
        else {
            parent.checked = false;
            parent.indeterminate = true;
        }
    }

    // Update parent chain recursively from a given node up to the root
    updateParentChainToRoot(nodeId) {
        const node = this.treeData.get(nodeId);
        if (!node || !node.parentIdentifier) return;

        const parent = this.treeData.get(node.parentIdentifier);
        if (!parent) return;

        // Calculate this parent's state
        this.calculateParentState(parent);

        // Continue recursively up to the root
        this.updateParentChainToRoot(parent.identifier);
    }

    // Update hidden field with selected values
    updateHiddenField() {
        if (!this.recordField) return;

        const selectedValues = [];
        this.treeData.forEach((node, nodeId) => {
            if (node.checked && node.selectable) {
                selectedValues.push(nodeId);
            }
        });

        this.recordField.value = selectedValues.join(',');
    }

    // Update selected tags display
    updateSelectedTags() {
        // Debounce mechanism to prevent excessive updates
        if (this.tagsUpdateTimeout) {
            clearTimeout(this.tagsUpdateTimeout);
        }

        this.tagsUpdateTimeout = setTimeout(() => {
            this.performTagsUpdate();
        }, 50);
    }

    // Perform the actual tags update
    performTagsUpdate() {
        if (!this.tagsContainer) return;

        // Get all selected nodes
        const selectedNodes = Array.from(this.treeData.values())
            .filter(node => node.checked && node.selectable)
            .sort((a, b) => a.name.localeCompare(b.name));

        // Clear existing tags
        this.tagsContainer.innerHTML = '';

        if (selectedNodes.length === 0) {
            this.tagsContainer.style.display = 'none';
            return;
        }

        this.tagsContainer.style.display = 'block';

        // Create tags for selected nodes
        selectedNodes.forEach(node => {
            const tag = document.createElement('span');
            tag.className = 'badge badge-tree-item me-1 mb-1 d-inline-flex align-items-center';
            tag.innerHTML = `
                <span class="me-1">${this.escapeHtml(node.name)}</span>
                <button type="button" class="btn-close btn-sm" 
                        aria-label="Entfernen" title="Entfernen"></button>
            `;

            // Add click handler to remove tag
            const removeBtn = tag.querySelector('.btn-close');
            removeBtn.addEventListener('click', (e) => {
                e.preventDefault();
                e.stopPropagation();
                this.removeNodeSelection(node.identifier);
            });

            this.tagsContainer.appendChild(tag);
        });
    }

    // Remove selection from a node
    removeNodeSelection(nodeId) {
        const node = this.treeData.get(nodeId);
        if (!node) return;

        // Uncheck the node
        node.checked = false;

        // Update parent states
        this.updateParentCheckboxes(nodeId);

        // Update tags display
        this.updateSelectedTags();

        // Update hidden field
        this.updateHiddenField();

        // Trigger change events
        this.triggerFieldChange();

        // Update visual states
        this.updateCheckboxStates();
    }

    // Expand all nodes
    expandAll() {
        this.treeData.forEach((node, nodeId) => {
            if (node.hasChildren) {
                this.expandedNodes.add(nodeId);
                node.expanded = true;
            }
        });

        this.scheduleBatchUpdate(() => {
            this.renderTree();
        });
    }

    // Collapse all nodes
    collapseAll() {
        this.expandedNodes.clear();
        this.treeData.forEach((node) => {
            node.expanded = false;
        });

        this.scheduleBatchUpdate(() => {
            this.renderTree();
        });
    }

    // Escape HTML to prevent XSS
    escapeHtml(text) {
        const div = document.createElement('div');
        div.textContent = text;
        return div.innerHTML;
    }

    // Trigger change events for TYPO3
    triggerFieldChange() {
        if (this.onFieldChangeItems && this.onFieldChangeItems.length > 0) {
            this.onFieldChangeItems.forEach(item => {
                if (typeof item === 'function') {
                    item();
                } else if (typeof item === 'string') {
                    try {
                        FormEngine.processOnFieldChange([item]);
                    } catch (error) {
                        console.error('Error processing field change:', error);
                    }
                }
            });
        }

        // Trigger native change event
        if (this.recordField) {
            const event = new Event('change', { bubbles: true });
            this.recordField.dispatchEvent(event);
        }
    }

    // Override observeTreeNodes for our vanilla implementation
    observeTreeNodes() {
        // Basic implementation for compatibility
        // Can be enhanced later if needed
    }

    // Batch DOM updates using RequestAnimationFrame
    scheduleBatchUpdate(callback) {
        this.renderQueue.add(callback);

        if (!this.updateScheduled) {
            this.updateScheduled = true;
            requestAnimationFrame(() => {
                this.processBatchUpdates();
            });
        }
    }

    processBatchUpdates() {
        // Process all queued updates in one frame
        this.renderQueue.forEach(callback => {
            try {
                callback();
            } catch (error) {
                console.error('Batch update error:', error);
            }
        });

        this.renderQueue.clear();
        this.updateScheduled = false;
    }

    // Periodically clean up memoization cache to prevent memory leaks
    cleanupMemoizationCache() {
        // Only keep recent memoization results (last 5 seconds)
        const now = Date.now();
        const maxAge = 5000; // 5 seconds

        // Clean time-based memoization entries
        this.memoizedResults.forEach((value, key) => {
            // If the value is a timestamp and it's older than maxAge, remove it
            if (typeof value === 'number' && now - value > maxAge) {
                this.memoizedResults.delete(key);
            }
        });

        // Limit the size of the cache to prevent unbounded growth
        if (this.memoizedResults.size > 1000) {
            // If cache is too large, keep only the most recent entries
            const entries = Array.from(this.memoizedResults.entries());
            const sortedEntries = entries
                .filter(([key, value]) => typeof value === 'number') // Only timestamp entries
                .sort((a, b) => b[1] - a[1]); // Sort by timestamp, newest first

            // Keep only the 500 most recent entries
            const entriesToKeep = sortedEntries.slice(0, 500);

            // Clear the cache and add back the entries to keep
            this.memoizedResults.clear();
            entriesToKeep.forEach(([key, value]) => {
                this.memoizedResults.set(key, value);
            });
        }

        // Also clean up the search cache if it's getting too large
        if (this.searchCache.size > 100) {
            this.searchCache.clear();
        }

        // Clean up node match cache if it's getting too large
        if (this.nodeMatchCache.size > 1000) {
            this.nodeMatchCache.clear();
        }
    }

    // Remove event listeners from a specific element
    removeEventListeners(element) {
        if (!element) return;

        // Find all elements with event listeners
        const elementsWithListeners = element.querySelectorAll('button, input, .ba-tree-label');

        // Create new elements without event listeners to replace the old ones
        elementsWithListeners.forEach(el => {
            if (el.parentNode) {
                const newEl = el.cloneNode(true);
                el.parentNode.replaceChild(newEl, el);
            }
        });
    }

    // Enhanced destroy method with comprehensive cleanup
    destroy() {
        // Clear all timeouts and intervals
        clearTimeout(this.searchTimeout);
        clearTimeout(this.tagsUpdateTimeout);
        clearTimeout(this.scrollTimeout);

        // Clear cache cleanup interval
        if (this.cacheCleanupInterval) {
            clearInterval(this.cacheCleanupInterval);
            this.cacheCleanupInterval = null;
        }

        // Remove scroll event listener if it exists
        if (this._hasScrollListener && this.treeContent) {
            this.treeContent.removeEventListener('scroll', this.handleTreeScroll);
            this._hasScrollListener = false;
        }

        // Remove all event listeners from tree elements
        if (this.treeContent) {
            this.removeEventListeners(this.treeContent);
        }

        if (this.tagsContainer) {
            this.removeEventListeners(this.tagsContainer);
        }

        // Clear all caches and data structures
        this.renderQueue.clear();
        this.treeData.clear();
        this.expandedNodes.clear();
        this.visibleNodes.clear();
        this.searchCache.clear();
        this.nodeMatchCache.clear();
        this.memoizedResults.clear();

        if (this.nodeElements) {
            this.nodeElements.clear();
        }

        if (this.searchIndex) {
            this.searchIndex.clear();
        }

        // Remove references to DOM elements
        this.treeContent = null;
        this.virtualContainer = null;
        this.tree = null;
        this.searchInput = null;
        this.tagsContainer = null;
        this.recordField = null;
    }
}

// Export the class for TYPO3
export { OptimizedSelectTreeElement };
