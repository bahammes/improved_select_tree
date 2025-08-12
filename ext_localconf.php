<?php

use BrainAppeal\ImprovedSelectTree\Backend\Form\Element\TcaSelectTreeElementWithExpandedLevels;

defined('TYPO3') or die();

call_user_func(
    static function ($extKey) {
        $GLOBALS['TYPO3_CONF_VARS']['SYS']['formEngine']['nodeRegistry'][1753264705] = [
            // TYPO3 has some special handling for the selectTree element, so we need to keep the name
            'nodeName' => 'selectTree',
            'priority' => 40,
            'class' => TcaSelectTreeElementWithExpandedLevels::class,
        ];
    },
    'improved_select_tree'
);
