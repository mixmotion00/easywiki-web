import type { LanguageFn } from 'highlight.js';

export const mermaid: LanguageFn = hljs => ({
  name: 'Mermaid',
  keywords: {
    keyword: [
      'flowchart graph sequenceDiagram classDiagram stateDiagram erDiagram journey gantt pie quadrantChart',
      'requirementDiagram gitGraph mindmap timeline sankey xychart block packet architecture kanban radar',
      'treemap C4Context C4Container C4Component C4Dynamic C4Deployment',
      'subgraph direction end participant actor activate deactivate autonumber loop alt else opt par and',
      'critical option break rect note Note over left right of class classDef style linkStyle click',
      'state title accTitle accDescr section dateFormat axisFormat excludes todayMarker',
    ].join(' '),
    literal: 'TB TD BT RL LR true false',
  },
  contains: [
    { scope: 'meta', begin: /%%\{/, end: /\}%%/ },
    hljs.COMMENT(/%%/, /$/),
    hljs.QUOTE_STRING_MODE,
    { scope: 'operator', match: /<\|--|--\|>|<-+>>?|-+>>?|-+\.-+>?|=+>|--[ox]|-{2,}|~{3,}|\.\.>/ },
    hljs.NUMBER_MODE,
  ],
});
