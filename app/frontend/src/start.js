if (new URLSearchParams(location.search).has('legacy')) {
  document.title = 'ThreadMind 思绪 · 并行探索工作台'
  import('./main.tsx')
} else {
  import('./canvas/board.js')
}
