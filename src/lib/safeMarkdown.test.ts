import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { SafeMarkdown } from '../components/docs/SafeMarkdown';

test('markdown script and onerror payloads render inert', () => {
  const html = renderToStaticMarkup(
    React.createElement(SafeMarkdown, {
      content:
        'Hello <script>alert(1)</script>\n\n<img src=x onerror=alert(1)>\n\n[click](javascript:alert(1))',
    })
  );
  assert.equal(html.includes('<script'), false);
  assert.equal(html.includes('<img'), false);
  assert.equal(html.includes('href="javascript:'), false);
  assert.match(html, /Hello/);
  assert.match(html, /&lt;script&gt;/);
});

test('external markdown links use noopener noreferrer', () => {
  const html = renderToStaticMarkup(
    React.createElement(SafeMarkdown, {
      content: '[docs](https://example.com/docs)',
    })
  );
  assert.match(html, /rel="noopener noreferrer"/);
  assert.match(html, /href="https:\/\/example.com\/docs"/);
});
