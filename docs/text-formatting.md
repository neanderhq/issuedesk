# Text formatting

Descriptions, comments, issue templates and project updates are stored as Markdown (up to
20,000 characters). People never have to see it: `components/text/text-editor.tsx` is the one
editor and `components/text/formatted-text.tsx` the one renderer.

## One parser

`lib/markdown.ts` reads Markdown with `mdast-util-from-markdown` and the GitHub extensions.
Reading, writing, search, notices and emails all go through it, so they agree on what is a
link and what is a star. Raw HTML is switched off in the parser and appears as typed. Links
may use `http`, `https` and `mailto`; anything else appears as typed.

`lib/plain-text.ts` gives the words without signs, link targets or picture addresses.

## Writing

The editor is [Tiptap](https://tiptap.dev) (MIT). `text-editor.tsx` loads it with a dynamic
import when a form opens or somebody goes into a comment box; pages that only show text do
not load it. Until it arrives, and if it cannot arrive, a plain field takes its place.

`document.ts` turns Markdown into the editor's document and back. It keeps the source of every
top-level part. On a change it writes only the parts that differ and copies the rest byte for
byte, with the gaps between them. What the editor does not know (raw HTML, footnotes,
definitions) becomes a part that shows its source and is written back as it is.
`tests/formatted-text.test.ts` checks this with 90 texts.

Pasted HTML goes through `paste.ts`: only known elements stay, without styles, handlers or
pictures from other sites.

## Checklists

Ticking an item while reading changes one character of the stored text. The item is found by
its place and its words. On a version conflict the change is made again on the latest text, so
two people ticking different items keep both.

## Pictures

A picture is an attachment of its issue: `![what it shows](/api/attachments/<id>)`. The
browser chooses the id, so the text has its final address before the upload ends, and sending
the same file again after a lost answer does not store it twice. The usual limits, content
checks and access checks apply. In a new issue the pictures wait in the browser until the
issue exists. Pictures added in a form that is left without saving are taken back.

Templates and project updates do not belong to an issue and cannot hold pictures.
