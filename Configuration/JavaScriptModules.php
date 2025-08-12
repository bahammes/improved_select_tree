<?php

return [
    'dependencies' => ['core', 'backend'],
    'tags' => [
        'backend.form',
    ],
    'imports' => [
        '@brainappeal/' => [
            'path' => 'EXT:improved_select_tree/Resources/Public/JavaScript/',
        ],
    ],
];
