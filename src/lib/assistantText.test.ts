import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

test('assistant text nodes escape script and onerror payloads', () => {
  const payload = '<script>alert(1)</script><img src=x onerror=alert(1)>';
  const html = renderToStaticMarkup(React.createElement('div', null, payload));
  assert.equal(html.includes('<script'), false);
  assert.equal(html.includes('<img'), false);
  assert.match(html, /&lt;script&gt;/);
  assert.match(html, /onerror/);
});
