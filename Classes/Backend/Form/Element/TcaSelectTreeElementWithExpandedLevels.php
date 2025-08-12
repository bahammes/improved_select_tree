<?php

declare(strict_types=1);

namespace BrainAppeal\ImprovedSelectTree\Backend\Form\Element;

use TYPO3\CMS\Backend\Form\Element\SelectTreeElement;
use TYPO3\CMS\Core\Page\JavaScriptModuleInstruction;

/**
 * Class TcaSelectTreeElementWithExpandedLevels
 *
 * Extends the functionality of the base SelectTreeElement class to provide
 * additional rendering capabilities for tree-based select elements.
 * Focuses on customizing the HTML output and supporting optimized performance configurations
 * for specific tree appearance settings.
 *
 * Adds the option "useOptimizedTree" that enables the use of optimized tree rendering
 *
 * Also adds the appearance option "overrideExpandedLevel": int that allows to set the number of expanded levels
 * instead of just expanding all or none of the level
 */
class TcaSelectTreeElementWithExpandedLevels extends SelectTreeElement
{

    /**
     * Pixel height of a single tree node
     *
     * @var int
     */
    protected $itemHeight = 28;

    /**
     * Adjusts the HTML output of the parent render method to account for specific configurations.
     *
     * This method modifies the `data-tree-expand-up-to-level` attribute in the rendered HTML
     * based on the `overrideExpandedLevel` value defined in the configuration's tree appearance settings.
     * If `overrideExpandedLevel` is greater than 1, the HTML attribute value will be updated accordingly.
     *
     * @return array The modified render output as an associative array.
     */
    public function render(): array
    {
        $resultArray = parent::render();
        $parameterArray = $this->data['parameterArray'];
        $config = $parameterArray['fieldConf']['config'];
        $appearance = !empty($config['treeConfig']['appearance']) ? $config['treeConfig']['appearance'] : [];
        $expandedLevels = (int)($appearance['overrideExpandedLevel'] ?? 1);
        if ($expandedLevels > 1) {
            $resultArray['html'] = preg_replace('/data-tree-expand-up-to-level="(\d+)"/', 'data-tree-expand-up-to-level="' . $expandedLevels . '"', $resultArray['html']);

        }

        if ($appearance['useOptimizedTree'] ?? false) {
            $formElementId = md5($parameterArray['itemFormElName']);
            $treeWrapperId = 'tree_' . $formElementId;
            $fieldId = 'tree_record_' . $formElementId;
            $onFieldChangeItems = $this->getOnFieldChangeItems($this->getFieldChangeFuncs());

            // Add performance-optimized CSS
            $resultArray['stylesheetFiles'][] = 'EXT:improved_select_tree/Resources/Public/JavaScript/OptimizedSelectTreeElement.css';

            $resultArray['javaScriptModules']['selectTreeElement'] = JavaScriptModuleInstruction::create(
                '@brainappeal/OptimizedSelectTreeElement.js',
                'OptimizedSelectTreeElement'
            )->instance($treeWrapperId, $fieldId, null, $onFieldChangeItems);
        }
        return $resultArray;
    }

}
