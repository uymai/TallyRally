// Score docs are keyed by anonymous-auth uid, so the same person playing from
// two devices (or after clearing site data) has two docs. Show one chip per name.
export function mergeScoresByName(scores) {
  const byName = new Map()
  for (const score of scores) {
    const existing = byName.get(score.name)
    if (existing) {
      existing.points += score.points ?? 0
    } else {
      byName.set(score.name, { name: score.name, points: score.points ?? 0 })
    }
  }
  return [...byName.values()].sort((a, b) => b.points - a.points)
}

export default function Scoreboard({ scores, currentPlayer }) {
  if (scores.length === 0) return null

  const merged = mergeScoresByName(scores)
  const topScore = merged[0].points

  return (
    <section className="scoreboard" aria-label="Scores">
      {merged.map((score) => (
        <div
          key={score.name}
          className={[
            'score-chip',
            score.name === currentPlayer ? 'score-chip--me' : '',
            score.points === topScore && score.points > 0 ? 'score-chip--leader' : '',
          ].join(' ')}
        >
          {score.points === topScore && score.points > 0 && (
            <span className="crown">👑</span>
          )}
          <span className="score-name">{score.name}</span>
          <span className="score-points">{score.points}</span>
        </div>
      ))}
    </section>
  )
}
