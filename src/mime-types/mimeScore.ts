// 'mime-score' back-ported to CommonJS

// Score RFC facets (see https://tools.ietf.org/html/rfc6838#section-3)
const FACET_SCORES: Record<string, number> = {
  'prs.': 100,
  'x-': 200,
  'x.': 300,
  'vnd.': 400,
  default: 900
}

// Score mime source (Logic originally from `jshttp/mime-types` module)
const SOURCE_SCORES: Record<string, number> = {
  nginx: 10,
  apache: 20,
  iana: 40,
  default: 30 // definitions added by `jshttp/mime-db` project?
}

const TYPE_SCORES: Record<string, number> = {
  // prefer application/xml over text/xml
  // prefer application/rtf over text/rtf
  application: 1,

  // prefer font/woff over application/font-woff
  font: 2,

  // prefer video/mp4 over audio/mp4 over application/mp4
  // See https://www.rfc-editor.org/rfc/rfc4337.html#section-2
  audio: 2,
  video: 3,

  default: 0
}

/**
 * Get each component of the score for a mime type.  The sum of these is the
 * total score.  The higher the score, the more "official" the type.
 *
 * The three tables are plain objects, as in 3.0.2, so a facet or type such as
 * `constructor` finds Object.prototype's property, as it does there.
 */
function mimeScore(mimeType: string, source = 'default'): number {
  if (mimeType === 'application/octet-stream') {
    return 0
  }

  const [type, subtype] = mimeType.split('/') as [string, string]

  const facet = subtype.replace(/(\.|x-).*/, '$1')

  const facetScore = (FACET_SCORES[facet] || FACET_SCORES.default) as number
  const sourceScore = (SOURCE_SCORES[source] || SOURCE_SCORES.default) as number
  const typeScore = (TYPE_SCORES[type] || TYPE_SCORES.default) as number

  // All else being equal prefer shorter types
  const lengthScore = 1 - mimeType.length / 100

  return facetScore + sourceScore + typeScore + lengthScore
}

export = mimeScore
