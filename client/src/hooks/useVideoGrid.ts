import { useState, useEffect, RefObject } from 'react';

export interface VideoGridLayout {
  cols: number;
  rows: number;
  tileWidth: number;
  tileHeight: number;
  containerWidth: number;
  containerHeight: number;
}

export function useVideoGrid(
  containerRef: RefObject<HTMLElement>,
  itemCount: number,
  aspectRatio = 1482 / 1570 // Quest Single Eye aspect ratio (~0.944) or 1.0
): VideoGridLayout {
  const [layout, setLayout] = useState<VideoGridLayout>({
    cols: 1,
    rows: 1,
    tileWidth: 0,
    tileHeight: 0,
    containerWidth: 0,
    containerHeight: 0,
  });

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const calculateOptimalGrid = (width: number, height: number, count: number): VideoGridLayout => {
      if (count <= 0) {
        return { cols: 1, rows: 1, tileWidth: 0, tileHeight: 0, containerWidth: width, containerHeight: height };
      }

      if (count === 1) {
        // Single stream: maximize within container keeping aspect ratio
        let w = width - 24;
        let h = w / aspectRatio;
        if (h > height - 24) {
          h = height - 24;
          w = h * aspectRatio;
        }
        return {
          cols: 1,
          rows: 1,
          tileWidth: Math.floor(w),
          tileHeight: Math.floor(h),
          containerWidth: width,
          containerHeight: height,
        };
      }

      if (count === 2) {
        // Dual streams: test side-by-side vs stacked
        const gap = 16;
        // Option A: 2 cols, 1 row
        const wA = (width - gap - 24) / 2;
        let hA = wA / aspectRatio;
        if (hA > height - 24) {
          hA = height - 24;
        }
        const areaA = wA * hA * 2;

        // Option B: 1 col, 2 rows
        const hB = (height - gap - 24) / 2;
        let wB = hB * aspectRatio;
        if (wB > width - 24) {
          wB = width - 24;
        }
        const areaB = wB * hB * 2;

        if (areaA >= areaB) {
          return {
            cols: 2,
            rows: 1,
            tileWidth: Math.floor(wA),
            tileHeight: Math.floor(hA),
            containerWidth: width,
            containerHeight: height,
          };
        } else {
          return {
            cols: 1,
            rows: 2,
            tileWidth: Math.floor(wB),
            tileHeight: Math.floor(hB),
            containerWidth: width,
            containerHeight: height,
          };
        }
      }

      // N >= 3: Find column count 1 <= c <= count that maximizes total rendered area
      let bestArea = 0;
      let bestCols = 1;
      let bestRows = count;
      let bestTileW = 0;
      let bestTileH = 0;
      const gap = 16;

      for (let c = 1; c <= count; c++) {
        const r = Math.ceil(count / c);
        const availW = (width - (c - 1) * gap - 24) / c;
        const availH = (height - (r - 1) * gap - 24) / r;

        if (availW <= 0 || availH <= 0) continue;

        let tileW = availW;
        let tileH = tileW / aspectRatio;

        if (tileH > availH) {
          tileH = availH;
          tileW = tileH * aspectRatio;
        }

        const area = tileW * tileH * count;
        if (area > bestArea) {
          bestArea = area;
          bestCols = c;
          bestRows = r;
          bestTileW = tileW;
          bestTileH = tileH;
        }
      }

      return {
        cols: bestCols,
        rows: bestRows,
        tileWidth: Math.floor(bestTileW),
        tileHeight: Math.floor(bestTileH),
        containerWidth: width,
        containerHeight: height,
      };
    };

    const update = () => {
      const rect = el.getBoundingClientRect();
      const newLayout = calculateOptimalGrid(rect.width, rect.height, itemCount);
      setLayout(newLayout);
    };

    update();

    const resizeObserver = new ResizeObserver(() => {
      update();
    });

    resizeObserver.observe(el);
    window.addEventListener('resize', update);

    return () => {
      resizeObserver.disconnect();
      window.removeEventListener('resize', update);
    };
  }, [containerRef, itemCount, aspectRatio]);

  return layout;
}
