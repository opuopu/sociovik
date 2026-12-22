// @ts-nocheck -- runs under Deno: deno test lib/branding_test.ts
import assert from 'node:assert/strict';
import {
  brandingPath, colorWarning, domainStatusFor, checkImage, contrastRatio, contrastWarning, dnsRecords, hslTriplet, isGtmId, normalizeDomain, normalizeHex,
  readableOn, statusLabel, themeVars, toRow, validateForm, EMPTY_FORM,
} from './branding.ts';

const png = (w, h) => {
  const b = new Uint8Array(64);
  b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const dv = new DataView(b.buffer);
  dv.setUint32(16, w); dv.setUint32(20, h);
  return b;
};
const ico = (w, h) => { const b = new Uint8Array(64); b.set([0, 0, 1, 0, 1, 0, w, h]); return b; };

Deno.test('normalizeHex accepts short and long forms', () => {
  assert.equal(normalizeHex('#ABC'), '#aabbcc');
  assert.equal(normalizeHex('1D5FC4'), '#1d5fc4');
  assert.equal(normalizeHex('red'), null);
  assert.equal(normalizeHex('#12345'), null);
  assert.equal(normalizeHex(null), null);
});

Deno.test('hslTriplet matches the theme form', () => {
  assert.equal(hslTriplet('#ffffff'), '0 0% 100%');
  assert.equal(hslTriplet('#000000'), '0 0% 0%');
  assert.match(hslTriplet('#1d5fc4'), /^\d+(\.\d)? \d+(\.\d)?% \d+(\.\d)?%$/);
});

Deno.test('contrast and readableOn', () => {
  assert.ok(contrastRatio('#000000', '#ffffff') > 20.9);
  assert.equal(readableOn('#02303f'), '#ffffff');
  assert.equal(readableOn('#ffee00'), '#02303f');
  assert.equal(contrastWarning('Primary', '#02303f'), null);
  assert.equal(contrastWarning('Primary', 'nope'), null);
  assert.match(contrastWarning('Primary', '#7a7a7a'), /hard to read/);
});

Deno.test('themeVars only sets what is chosen', () => {
  assert.deepEqual(themeVars(null), {});
  assert.deepEqual(themeVars({ primary_color: null, secondary_color: null, sidebar_color: null }), {});
  const v = themeVars({ primary_color: '#aa0000', secondary_color: null, sidebar_color: '#ffffff' });
  assert.ok(v['--primary'] && v['--ring'] && v['--primary-hover'] && v['--primary-foreground']);
  assert.ok(v['--sidebar'] && v['--sidebar-foreground'] && v['--sidebar-border']);
  assert.equal('--accent' in v, false);
  assert.equal(v['--sidebar'], '0 0% 100%');
  assert.equal(v['--sidebar-foreground'], hslTriplet('#02303f'));
  const w = themeVars({ primary_color: null, secondary_color: '#00aa88', sidebar_color: null });
  assert.ok(w['--accent'] && w['--accent-foreground']);
});

Deno.test('GTM id and domain checks', () => {
  assert.equal(isGtmId('GTM-ABC123'), true);
  assert.equal(isGtmId('gtm-abc123'), false);
  assert.equal(isGtmId('GTM-1"><script>'), false);
  assert.equal(isGtmId('UA-12345'), false);
  assert.equal(normalizeDomain('https://App.Acme.com/path'), 'app.acme.com');
  assert.equal(normalizeDomain('localhost'), null);
  assert.equal(normalizeDomain('not a domain'), null);
});

Deno.test('validateForm and toRow', () => {
  assert.deepEqual(validateForm(EMPTY_FORM), {});
  const bad = validateForm({ ...EMPTY_FORM, primary_color: 'x', sender_email: 'a', privacy_url: 'javascript:alert(1)', terms_url: 'ftp://x.com', gtm_id: 'GTM', custom_domain: 'a b', brand_name: 'x'.repeat(61) });
  assert.deepEqual(Object.keys(bad).sort(), ['brand_name', 'custom_domain', 'gtm_id', 'primary_color', 'privacy_url', 'sender_email', 'terms_url']);
  const row = toRow({ ...EMPTY_FORM, brand_name: '  ', primary_color: '#ABC', custom_domain: 'HTTPS://App.Acme.com', gtm_id: 'gtm-abc123', sender_email: ' Hi@Acme.com ' });
  assert.equal(row.brand_name, null);
  assert.equal(row.primary_color, '#aabbcc');
  assert.equal(row.custom_domain, 'app.acme.com');
  assert.equal(row.gtm_id, 'GTM-ABC123');
  assert.equal(row.sender_email, 'hi@acme.com');
});

Deno.test('checkImage enforces type, size and favicon dimensions', () => {
  assert.equal(checkImage('logo', 1000, png(100, 100)).ok, true);
  assert.equal(checkImage('logo', 3 * 1024 * 1024 + 1, png(100, 100)).ok, false);
  assert.equal(checkImage('logo', 0, png(1, 1)).ok, false);
  const svg = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"></svg>');
  assert.equal(checkImage('logo', 100, svg).ok, false);
  assert.equal(checkImage('login', 100, svg).ok, false);
  assert.equal(checkImage('favicon', 2000, png(32, 32)).ok, true);
  assert.equal(checkImage('favicon', 2000, png(64, 64)).ok, false);
  assert.equal(checkImage('favicon', 2000, ico(32, 32)).ok, true);
  assert.equal(checkImage('favicon', 2000, ico(16, 16)).ok, false);
  assert.equal(checkImage('favicon', 100 * 1024 + 1, png(32, 32)).ok, false);
  const jpg = new Uint8Array(64); jpg.set([0xff, 0xd8, 0xff]);
  assert.equal(checkImage('logo', 10, jpg).ok, true);
  assert.equal(checkImage('favicon', 10, jpg).ok, false);
  const r = checkImage('login', 10, png(10, 10));
  assert.equal(r.ok && r.ext, 'png');
});

Deno.test('dns records and labels', () => {
  assert.equal(dnsRecords(null, null).length, 0);
  assert.equal(dnsRecords('app.acme.com', null)[0].type, 'CNAME');
  assert.equal(dnsRecords('app.acme.com', 'hi@mail.acme.com').length, 2);
  assert.equal(statusLabel('pending_verification'), 'Not verified');
  assert.equal(statusLabel('none'), 'Not set');
  assert.equal(brandingPath('w', 'logo', 'r', 'png'), 'w/logo-r.png');
});

Deno.test('colorWarning flags primary white and passes dark primary', () => {
  assert.match(colorWarning('primary', 'Primary colour', '#FFFFFF'), /hard to see/);
  assert.equal(colorWarning('primary', 'Primary colour', '#1d5fc4'), null);
  assert.equal(colorWarning('primary', 'Primary colour', 'nope'), null);
  assert.match(colorWarning('sidebar', 'Sidebar colour', '#7a7a7a'), /hard to read/);
});

Deno.test('GTM and domain messages, status only for saved domain', () => {
  assert.equal(validateForm({ ...EMPTY_FORM, gtm_id: 'abc' }).gtm_id, 'Use the format GTM-XXXXXXX');
  assert.ok(validateForm({ ...EMPTY_FORM, custom_domain: 'not a domain' }).custom_domain);
  assert.ok(validateForm({ ...EMPTY_FORM, sender_email: 'bad-email' }).sender_email);
  assert.equal(domainStatusFor(null, 'app.acme.com'), 'none');
  assert.equal(domainStatusFor({ custom_domain: 'app.acme.com', domain_status: 'pending_verification' }, 'app.acme.com'), 'pending_verification');
  assert.equal(domainStatusFor({ custom_domain: 'app.acme.com', domain_status: 'verified' }, 'other.acme.com'), 'none');
  assert.equal(themeVars({ primary_color: null, secondary_color: null, sidebar_color: null, login_bg_color: '#ffffff' })['--login-bg'], '0 0% 100%');
});
