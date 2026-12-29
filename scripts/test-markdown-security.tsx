import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { getSchema } from '@tiptap/core';
import { DOMParser as EditorParser, DOMSerializer } from '@tiptap/pm/model';
import { Window } from 'happy-dom';
import { OpenText, toEditor } from '../components/text/document';
import { textExtensions } from '../components/text/extensions';
import { FormattedText } from '../components/text/formatted-text';
import { cleanPasted } from '../components/text/paste';
import { wordsOf } from '../lib/markdown';

const file = '/api/attachments/11111111-2222-4333-8444-555555555555';
const read = (value: string) => renderToStaticMarkup(<FormattedText value={value} />);

// Reading.
const unsafe = [
  '<img src=x onerror=alert(1)>',
  '# <script>alert(1)</script>',
  '**<svg onload=alert(1)>**',
  '[click](javascript:alert(1))',
  '[click](JaVaScRiPt:alert(1))',
  '[click](java&#x0A;script:alert(1))',
  '[click](&#106;avascript:alert(1))',
  '[click](vbscript:x) [click](file:///etc/passwd) [click](blob:https://example.test/x)',
  '[broken](https://?)',
  '[quote](https://example.test/"onclick=alert(1))',
  '[title](https://example.test "x\\" onmouseover=alert(1) y=\\"")',
  '[click](data:text/html;base64,PHNjcmlwdD4=)',
  '[ref][one]\n\n[one]: javascript:alert(1)',
  '<javascript:alert(1)>',
  '- <img src=x onerror=alert(1)>',
  '- [ ] <iframe src=https://example.test></iframe>',
  '| <script>alert(1)</script> | <br onclick=alert(1)> |\n|-|-|\n| <style>*{display:none}</style> | <a href=javascript:alert(1)>x</a> |',
  '```html\n<script>alert(1)</script>\n```',
  '```"><img src=x onerror=alert(1)>\nx\n```',
  '> <object data=x></object>\n\n<form action=x><input></form>',
  '![x](javascript:alert(1)) ![x](data:image/svg+xml,<svg/onload=alert(1)>)',
  '![x" onerror="alert(1)](https://elsewhere.test/a.png)',
  '[^1]\n\n[^1]: <script>alert(1)</script>',
];
const parse = (html: string) => { const page = new Window().document; page.body.innerHTML = html; return page as unknown as Document; };
/** Looks at what a browser would build: no element or attribute that acts, and no address besides safe links and own files. */
function assertSafe(html: string, from: string) {
  for (const element of parse(html).body.querySelectorAll('*')) {
    assert.doesNotMatch(element.tagName, /^(?:script|svg|math|iframe|object|embed|video|form|input|style|link|meta|base|template)$/i, `${from}\n${html}`);
    for (const { name, value } of element.attributes) {
      assert.doesNotMatch(name, /^on|^(?:srcdoc|srcset|action|formaction|background|xlink:href)$/i, `${from}\n${html}`);
      if (name === 'href') assert.match(value, /^(?:https?:\/\/|mailto:)/, `${from}\n${html}`);
      if (name === 'src') assert.match(value, /^\/api\/attachments\/[0-9a-f-]{36}$/, `${from}\n${html}`);
      if (name === 'style') assert.doesNotMatch(value, /url\(|position|display/i, `${from}\n${html}`);
    }
  }
}
for (const value of unsafe) {
  assertSafe(read(value), value);
  assert.doesNotMatch(read(value), /<img\b/, value);
}
const valid = read('[Documentation](https://example.test/docs)');
assert.match(valid, /href="https:\/\/example.test\/docs"/);
assert.match(valid, /rel="noreferrer"/);

// Only pictures that were added here are loaded. Every other address is a link or stays as typed.
assert.match(read(`![Plan](${file})`), new RegExp(`<img [^>]*src="${file}" alt="Plan"`));
for (const address of ['https://elsewhere.test/a.png', '//elsewhere.test/a.png', `https://elsewhere.test${file}`, `${file}/../../session`, `${file}?x=1`, '/api/export.csv', '/api/attachments/x']) assert.doesNotMatch(read(`![Plan](${address})`), /<img\b/, address);
assert.match(read('![Plan](https://elsewhere.test/a.png)'), /<a href="https:\/\/elsewhere.test\/a.png"[^>]*>Plan<\/a>/);

// The editor shows the same text without anything that runs, and keeps it as it was.
const window = new Window();
const document = window.document as unknown as Document;
const schema = getSchema(textExtensions);
for (const value of unsafe) {
  const doc = schema.nodeFromJSON(toEditor(value));
  const box = document.createElement('div');
  box.append(DOMSerializer.fromSchema(schema).serializeFragment(doc.content, { document }));
  assert.equal(box.querySelector('script,svg,iframe,object,embed,form,style,img'), null, value);
  for (const link of box.querySelectorAll('a')) assert.match(link.getAttribute('href') ?? '', /^(?:https?:|mailto:)/, value);
  assert.equal(new OpenText(value, doc).write(doc), value);
}

// Pasting.
const added: File[] = [];
function paste(html: string) {
  added.length = 0;
  const clean = cleanPasted(html, parse, (picture) => { added.push(picture); return file; });
  const body = parse(clean).body;
  const doc = EditorParser.fromSchema(schema).parse(body);
  doc.check();
  return { clean, text: new OpenText('', schema.nodeFromJSON(toEditor(''))).write(doc) };
}
for (const html of [
  '<p>a<script>alert(1)</script></p>', '<img src=x onerror=alert(1)>', '<p onclick="alert(1)" id="a" class="b">a</p>', '<svg onload=alert(1)><text>a</text></svg>', '<a href="javascript:alert(1)">a</a>', '<a href=" java\nscript:alert(1)">a</a>',
  '<iframe src="https://example.test"></iframe>', '<form action="https://example.test"><input value=x><button>Go</button></form>', '<style>*{color:red}</style><p>a</p>', '<math><mi xlink:href="javascript:alert(1)">a</mi></math>', '<object data="x"></object><embed src=x><video src=x onerror=alert(1)></video>',
  '<base href="https://elsewhere.test"><p>a</p>', '<p style="background:url(https://elsewhere.test/x)">a</p>', '<img src="data:image/svg+xml;base64,PHN2Zy8+">', '<template><img src=x onerror=alert(1)></template>', '<p>a</p><!--[if x]><script>alert(1)</script><![endif]-->',
]) {
  const { clean, text } = paste(html);
  assertSafe(clean, html);
  assert.doesNotMatch(clean, /url\(|elsewhere/, html);
  assertSafe(read(text), html);
  assert.equal(added.length, 0, html);
}
assert.equal(paste('<p style="color:red;font-family:Papyrus;font-size:40px">Red <span style="font-weight:700">bold</span> <i>it</i> <s>old</s> <code>x</code></p>').text, 'Red **bold** *it* ~~old~~ `x`');
assert.equal(paste('<h2 style="font-weight:700">Title</h2><ul><li>a<ul><li>b</li></ul></li></ul><ol start="3"><li>c</li></ol><blockquote><p>q</p></blockquote><hr><pre><code class="language-js">x = 1\ny</code></pre>').text, '## Title\n\n- a\n  - b\n\n3. c\n\n> q\n\n---\n\n```js\nx = 1\ny\n```');
assert.equal(paste('<b style="font-weight:normal" id="docs-internal-guid-1"><p><span style="font-weight:400">Plain</span></p></b>').text, 'Plain');
assert.equal(paste('<ul class="contains-task-list"><li><input type="checkbox" checked> done</li><li><label><input type="checkbox"> open</label></li></ul>').text, '- [x] done\n- [ ] open');
assert.equal(paste('<table><tr><td colspan="2">Wide</td></tr><tr><td>a</td><td><ul><li>b</li></ul></td></tr></table>').text, '| Wide | |\n| - | - |\n| a | b |');
assert.equal(paste('<p><img src="https://elsewhere.test/a.png" alt="Plan"></p>').text, '[Plan](https://elsewhere.test/a.png)');
assert.equal(paste('<p><img src="data:image/png;base64,iVBORw0KGgo=" alt="Plan"></p>').text, `![Plan](${file})`);
assert.equal(added.length, 1);
assert.equal(paste('<p class="MsoListParagraphCxSpFirst" style="mso-list:l0 level1 lfo1"><span style="mso-list:Ignore">1.<span>  </span></span>One<o:p></o:p></p><p class="MsoListParagraphCxSpLast" style="mso-list:l0 level2 lfo1"><span style="mso-list:Ignore">a.</span>Deep</p><p class="MsoNormal">After</p>').text, '1. One\n   1. Deep\n\nAfter');
assert.equal(wordsOf('<b>x</b>'), '<b>x</b>');
console.log('Reading, writing and pasting treat HTML as text and only create safe links and own pictures');
process.exit(0);
