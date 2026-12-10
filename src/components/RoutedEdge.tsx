import { BaseEdge, type Edge, type EdgeProps } from '@xyflow/react';
import type { JSX } from 'react';

type Point = { x: number; y: number };

/** The bends dagre chose for an arrow, between its two cards. */
export type RoutedEdgeData = { bends: Point[] };

export type RoutedEdgeType = Edge<RoutedEdgeData, 'routed'>;

// One curve per step, leaving and reaching each point level, so the arrow runs flat through the gaps between cards.
function smoothPath(points: Point[]): string {
  const [start, ...rest] = points;
  let path = `M ${start.x} ${start.y}`;
  let previous = start;

  for (const point of rest) {
    const half = (point.x - previous.x) / 2;
    path += ` C ${previous.x + half} ${previous.y} ${point.x - half} ${point.y} ${point.x} ${point.y}`;
    previous = point;
  }

  return path;
}

// An arrow that follows the path dagre laid out around the cards, from the source handle to the target handle.
export function RoutedEdge({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  data,
  markerEnd,
  style,
}: EdgeProps<RoutedEdgeType>): JSX.Element {
  const bends = data?.bends ?? [];
  const points = [{ x: sourceX, y: sourceY }, ...bends, { x: targetX, y: targetY }];

  return <BaseEdge id={id} path={smoothPath(points)} markerEnd={markerEnd} style={style} />;
}
