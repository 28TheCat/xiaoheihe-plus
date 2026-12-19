/**
 * 小黑盒瀑布流布局计算模块
 */
window.XiaoheiheMasonryLayout = (() => {
  function resolveGrid(containerWidth, settingColumns, gap, cardWidth) {
    const manual = Number.isInteger(settingColumns) && settingColumns >= 2 && settingColumns <= 6;
    // 自动模式按目标宽度估算列数，放不下最小宽度时减列。
    const capacity = Math.floor((containerWidth + gap) / (cardWidth.min + gap));
    const preferred = Math.round((containerWidth + gap) / (cardWidth.target + gap));
    const autoCount = Math.max(1, Math.min(capacity, preferred));
    const colCount = manual ? (containerWidth < 520 ? 1 : settingColumns) : autoCount;
    const available = resolveColumnWidth(containerWidth, colCount, gap);
    const colWidth = manual ? available : Math.min(available, cardWidth.max);
    const offset = Math.floor((containerWidth - colCount * colWidth - (colCount - 1) * gap) / 2);
    return { colCount, colWidth, offset };
  }

  function resolveColumnWidth(containerWidth, columnCount, gap) {
    if (containerWidth <= 0) return 0;
    const cols = Math.max(1, columnCount);
    return Math.max(1, Math.floor((containerWidth - gap * (cols - 1)) / cols));
  }

  function computeMasonry(items, containerWidth, columnCount, gap) {
    if (!items.length || containerWidth <= 0) {
      return { colWidth: Math.max(0, Math.floor(containerWidth)), positions: [], totalHeight: 0 };
    }

    const cols = Math.max(1, columnCount);
    const roundedGap = Math.round(gap);
    const colWidth = resolveColumnWidth(containerWidth, cols, roundedGap);
    const colHeights = new Array(cols).fill(0);
    const positions = [];

    for (let i = 0; i < items.length; i++) {
      let minCol = 0;
      for (let c = 1; c < cols; c++) {
        if (colHeights[c] < colHeights[minCol]) {
          minCol = c;
        }
      }

      const x = Math.round(minCol * (colWidth + roundedGap));
      const y = Math.round(colHeights[minCol]);
      positions.push({ x, y, width: colWidth });

      const h = Math.ceil(items[i].height || 0);
      colHeights[minCol] = y + h + roundedGap;
    }

    const totalHeight = Math.max(0, ...colHeights) - (items.length ? roundedGap : 0);
    return { colWidth, positions, totalHeight: Math.max(0, Math.ceil(totalHeight)) };
  }

  return {
    resolveGrid,
    resolveColumnWidth,
    computeMasonry,
  };
})();
