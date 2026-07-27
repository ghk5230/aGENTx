// Loading placeholders shaped like the content they stand in for, so the layout
// doesn't jump when real data lands. The shimmer is suppressed under
// prefers-reduced-motion (see styles.css).

export function Skeleton({ w = '100%', h = 11, radius = 6 }) {
  return <span className="skel" style={{ width: w, height: h, borderRadius: radius }} />
}

// Paragraph stand-in: a short last line reads as text rather than as bars.
export function SkeletonLines({ lines = 3, className = '' }) {
  const width = (i) => (i === lines - 1 ? '48%' : i % 2 ? '86%' : '97%')
  return (
    <div className={`skel-lines ${className}`}>
      {Array.from({ length: lines }, (_, i) => <Skeleton key={i} w={width(i)} />)}
    </div>
  )
}
