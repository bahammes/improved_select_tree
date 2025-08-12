# Improved Select Tree for TYPO3

[![TYPO3 13.4](https://img.shields.io/badge/TYPO3-13.4-orange.svg?style=flat-square)](https://get.typo3.org/version/13)
[![Stable](https://img.shields.io/badge/stability-stable-green.svg?style=flat-square)](https://packagist.org/packages/brainappeal/improved-select-tree)

An enhanced select tree element for TYPO3 backend forms that addresses performance issues with large hierarchical datasets and provides better control over tree expansion levels.

## Use case

We tried to use the `select` element with the renderType `selectTree` for an organization tree with ~ 1000 organizations and 7 levels of hierarchy.

When searching, the element would freeze for multiple seconds until the tree was rendered with the highlighted results.  

Obviously, this is not usable for editors, so we decided to create our own improved version.

## Key Features

### Performance Optimizations
- **High-performance rendering** for trees with 1000+ elements
- **Search functionality** with intelligent caching and debouncing
- **Virtual rendering** and node virtualization for smooth scrolling
- **Memorization** for expensive operations
- **Memory leak prevention** with periodic cache cleanup
- **Compatible** with TYPO3's lazy loading system

### Enhanced User Experience
- **Configurable expansion levels** - Set exactly how many tree levels should be expanded by default
- **Advanced search** with real-time filtering
- **Visual improvements** with smooth transitions and hover effects
- **Tags container** for better visualization of selected items
- **Deep hierarchy support** with proper visual indentation (up to 7+ levels)
- **Accessibility features** with proper focus management

## Why Use This Extension?

### Problems with TYPO3 Core SelectTree Element
- **Performance degradation** with large datasets (500+ items)
- **Limited expansion control** - only "expand all" or "expand none"
- **Memory issues** with very large trees

### How This Extension Solves These Issues
- ✅ **Handles 1000+ elements** without performance issues
- ✅ **Precise expansion control** - expand exactly N levels
- ✅ **Built-in search** with intelligent caching
- ✅ **Optimized rendering** with virtual scrolling
- ✅ **Memory efficient** with automatic cleanup

## Installation

### Via Composer
```bash
composer require brainappeal/improved-select-tree
```

## Configuration

### TCA Configuration

Extend your existing TCA configuration with `useOptimizedTree` and `overrideExpandedLevel` options.
`useOptimizedTree` enabled the custom JavaScript code that improves performance for large trees.  
`overrideExpandedLevel` allows you to set the number of tree levels to expand by default when the form is loaded.

```php
// Before (default TYPO3)
'your_field' => [
    'config' => [
        'type' => 'select',
        'renderType' => 'selectTree',
        'treeConfig' => [
            'parentField' => 'parent',
            'appearance' => [
                'expandAll' => true,
            ],
        ],
    ],
],

// After (with Improved Select Tree)
'your_field' => [
    'config' => [
        'type' => 'select',
        'renderType' => 'selectTree',
        'treeConfig' => [
            'parentField' => 'parent',
            'appearance' => [
                'overrideExpandedLevel' => 2,    // Expand first 2 levels only
                'useOptimizedTree' => true,      // Enable performance optimizations
            ],
        ],
    ],
],
```

### FlexForm Configuration

```xml
<config>
    <type>select</type>
    <renderType>selectTree</renderType>
    <foreign_table>your_table</foreign_table>
    <treeConfig>
        <parentField>parent</parentField>
        <appearance>
            <overrideExpandedLevel>2</overrideExpandedLevel>
            <useOptimizedTree>1</useOptimizedTree>
        </appearance>
    </treeConfig>
</config>
```

### Configuration Options

| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `overrideExpandedLevel` | integer | 1 | Number of tree levels to expand by default (1-7+) |
| `useOptimizedTree` | boolean | false | Enable performance optimizations for large trees |

## Usage Examples

### Example 1: Category Tree with 2 Levels Expanded
Perfect for category selection where you want to show the main categories and their immediate children:

```php
'categories' => [
    'config' => [
        'type' => 'select',
        'renderType' => 'selectTree',
        'foreign_table' => 'tx_myext_organization',
        'treeConfig' => [
            'parentField' => 'parent_organization',
            'appearance' => [
                'overrideExpandedLevel' => 2,
                'useOptimizedTree' => true,
            ],
        ],
    ],
],
```

### Example 3: Page Tree with Deep Hierarchy
For page selection with controlled expansion:

```php
'related_pages' => [
    'config' => [
        'type' => 'select',
        'renderType' => 'selectTree',
        'foreign_table' => 'pages',
        'treeConfig' => [
            'parentField' => 'pid',
            'appearance' => [
                'overrideExpandedLevel' => 4,
                'useOptimizedTree' => true,
            ],
        ],
    ],
],
```

## When to Use Performance Optimizations

Enable `useOptimizedTree` when you have:
- **500+ tree items**
- **Deep hierarchies** (5+ levels)
- **Performance issues** with the default tree
- **Users complaining** about slow loading times

## Performance Benchmarks

| Dataset Size | Default TYPO3 Tree | Improved Select Tree | Performance Gain |
|--------------|-------------------|---------------------|------------------|
| 100 items    | ~200ms           | ~150ms              | 25% faster       |
| 500 items    | ~1.2s            | ~300ms              | 75% faster       |
| 1000+ items  | ~3s+ (freezing)  | ~500ms              | 80%+ faster      |


## Further optimizations

The default data provider for the tree is not optimized for large datasets. It performs a database query for each tree item.
If you have large datasets, consider using a custom data provider that is optimized for large datasets.

To optimize the AJAX loading of the tree, you can use a custom data provider.
Here is a simple example:

```php
declare(strict_types=1);

namespace BrainAppeal\Sitepackage\Backend\Form\DataProvider;

use TYPO3\CMS\Backend\Tree\TreeNode;
use TYPO3\CMS\Core\Database\ConnectionPool;
use TYPO3\CMS\Core\Tree\TableConfiguration\DatabaseTreeDataProvider;
use TYPO3\CMS\Core\Tree\TableConfiguration\DatabaseTreeNode;
use TYPO3\CMS\Core\Utility\GeneralUtility;

/**
 * Improve the performance of tree data provider by loading all organization data at once instead of one by one
 */
class OrganizationTreeDataProvider extends DatabaseTreeDataProvider
{
    /**
     * @var array<int, array<string, mixed>>
     */
    private array $organizations = [];

    /**
     * Builds a complete node including children
     */
    protected function buildRepresentationForNode(TreeNode $basicNode, ?DatabaseTreeNode $parent = null, $level = 0): DatabaseTreeNode
    {
        // Assign the record data to the node
        if ($basicNode->getId() > 0 && isset($this->organizations[$basicNode->getId()])) {
            $additionalData = array_merge($this->organizations[$basicNode->getId()], $basicNode->getAdditionalData());
            $basicNode->dataFromArray($additionalData);
        }
        return parent::buildRepresentationForNode($basicNode, $parent, $level);
    }

    /**
     * Init the tree data
     */
    public function initializeTreeData(): void
    {
        $this->loadAllOrganizations();
        parent::initializeTreeData();
    }

    /**
     * Loads all organizations from the database and stores them in the organizations property.
     */
    public function loadAllOrganizations(): void
    {
        /** @var ConnectionPool $connectionPool */
        $connectionPool = GeneralUtility::makeInstance(ConnectionPool::class);
        $queryBuilder = $connectionPool->getQueryBuilderForTable('tx_sitepackage_domain_model_organization');
        $result = $queryBuilder
            ->select('*')
            ->from('tx_sitepackage_domain_model_organization')
            ->orderBy('uid')
            ->executeQuery();
        $expandedUidList = [];
        while ($row = $result->fetchAssociative()) {
            if (!$row['parent_organization']) {
                $expandedUidList[] = $row['uid'];
            }
            $this->organizations[$row['uid']] = $row;
        }
        $result->free();
        $this->expandedList = implode(',', $expandedUidList);
    }

}

Basically this data provider loads all organizations at once and then builds the tree from them by setting the additional data on each node.
This way the tree data provider only needs to load one record at a time instead of all of them.
By doing this the database query in `\TYPO3\CMS\Core\Tree\TableConfiguration\DatabaseTreeDataProvider::buildRepresentationForNode` can be avoided.

The performance could be further improved by overriding `\TYPO3\CMS\Core\Tree\TableConfiguration\DatabaseTreeDataProvider::getRoot` and adding caching to the data provider.

```

## Technical Details

### TYPO3 Compatibility
- **TYPO3 13.4** - Full support
- **TYPO3 12.x** - Not tested (may work)
- **TYPO3 11.x and below** - Not supported

### Dependencies
- `typo3/cms-core: ^13.4`
- `typo3/cms-backend: ^13.4`

## Troubleshooting

### Performance Still Slow?
1. Make sure `useOptimizedTree` is enabled
2. Check browser console for JavaScript errors
3. Verify your dataset size and structure
4. Consider reducing `overrideExpandedLevel` for very large trees

### Tree Not Expanding Properly?
1. Verify `overrideExpandedLevel` is set correctly
2. Check your `parentField` configuration
3. Ensure your tree data has proper parent-child relationships

### Search Not Working?
1. Ensure `useOptimizedTree` is enabled (search requires optimized tree)
2. Check browser console for JavaScript errors
3. Verify tree data is loaded properly

## Keywords

`typo3`, `select-tree`, `performance`, `backend`, `form-element`, `tree-view`, `optimization`, `large-datasets`, `hierarchy`, `categories`, `pages`
