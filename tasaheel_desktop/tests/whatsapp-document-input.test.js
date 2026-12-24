// A PDF must only ever go into WhatsApp's document input, never the photo/video or sticker ones.
const test = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const path = require('node:path')

test('only the document input takes the PDF', () => {
  const src = fs.readFileSync(path.join(__dirname, '../whatsapp-extension/page.js'), 'utf8')
  const fn = src.match(/function isDocumentInput\(input\) \{[\s\S]*?\n  \}/)[0]
  const isDocumentInput = new Function(`return (${fn})`)()
  const takes = (accept) => isDocumentInput({ getAttribute: () => accept })
  for (const accept of ['*', '*/*', null, 'application/pdf', '.pdf,.docx']) assert.ok(takes(accept), String(accept))
  for (const accept of ['image/*,video/mp4,video/3gpp,video/quicktime', 'image/*', 'audio/*', 'video/*']) assert.ok(!takes(accept), accept)
})
