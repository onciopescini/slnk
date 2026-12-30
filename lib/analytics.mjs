import { createHash } from 'node:crypto';
import { clientIp, hostFromReferrer } from './util.mjs';

const BOT_PATTERN = /bot\b|bot\/|crawler|spider|slurp|bingpreview|facebookexternalhit|whatsapp|telegrambot|discordbot|twitterbot|linkedinbot|applebot|google-inspectiontool|headlesschrome|phantomjs|python-requests|python-urllib|go-http-client|okhttp|libwww-perl|curl\/|wget\/|axios\/|node-fetch|undici|scrapy|semrush|ahrefs|mj12|petalsearch|yandex|baiduspider|duckduckbot|pinterestbot|slackbot|embedly|quora link preview|vkshare|redditbot|iframely/i;

const BROWSERS = [
  ['Edge', /Edg(?:e|A|iOS)?\/(\d+)/],
  ['Opera', /(?:OPR|OPiOS|Opera)\/(\d+)/],
  ['Samsung Internet', /SamsungBrowser\/(\d+)/],
  ['Firefox', /(?:Firefox|FxiOS)\/(\d+)/],
  ['Chrome', /(?:Chrome|CriOS|Chromium)\/(\d+)/],
  ['Safari', /Version\/(\d+).*Safari/],
  ['Safari', /Safari\/(\d+)/]
];

const COUNTRY_HEADERS = [
  'cf-ipcountry',
  'x-vercel-ip-country',
  'x-country-code',
  'cloudfront-viewer-country',
  'x-geo-country'
];

let regionNames = null;
try {
  regionNames = new Intl.DisplayNames(['en'], { type: 'region' });
} catch {
  regionNames = null;
}

export function isBot(userAgent) {
  if (!userAgent || !userAgent.trim()) return true;
  return BOT_PATTERN.test(userAgent);
}

export function parseUserAgent(userAgent) {
  const ua = userAgent || '';
  if (isBot(ua)) {
    return { browser: 'Bot', os: 'Bot', device: 'bot' };
  }
  let browser = 'Other';
  for (const [name, pattern] of BROWSERS) {
    if (pattern.test(ua)) {
      browser = name;
      break;
    }
  }
  let os = 'Other';
  if (/Windows NT 10/.test(ua)) os = 'Windows';
  else if (/Windows/.test(ua)) os = 'Windows';
  else if (/iPhone|iPad|iPod/.test(ua)) os = 'iOS';
  else if (/Android/.test(ua)) os = 'Android';
  else if (/Mac OS X|Macintosh/.test(ua)) os = 'macOS';
  else if (/CrOS/.test(ua)) os = 'ChromeOS';
  else if (/Linux/.test(ua)) os = 'Linux';

  let device = 'desktop';
  if (/iPad|Tablet|PlayBook|Silk|Android(?!.*Mobile)/i.test(ua)) device = 'tablet';
  else if (/Mobi|iPhone|iPod|Android.*Mobile|Windows Phone/i.test(ua)) device = 'mobile';

  return { browser, os, device };
}

export function parseCountry(headers, acceptLanguage) {
  for (const header of COUNTRY_HEADERS) {
    const value = headers[header];
    if (typeof value === 'string' && /^[A-Za-z]{2}$/.test(value) && value.toUpperCase() !== 'XX') {
      return value.toUpperCase();
    }
  }
  const language = String(acceptLanguage ?? '').split(',')[0]?.trim();
  const match = language?.match(/[-_]([A-Za-z]{2})(?:;|$)/);
  if (match) {
    const code = match[1].toUpperCase();
    if (code !== 'EN' && regionNames?.of(code)) return code;
  }
  return '';
}

export function countryName(code) {
  if (!code) return 'Unknown';
  try {
    return regionNames?.of(code) ?? code;
  } catch {
    return code;
  }
}

export function visitorId(req, salt) {
  const ip = clientIp(req);
  const ua = req.headers['user-agent'] ?? '';
  return createHash('sha256').update(`${salt}|${ip}|${ua}`).digest('hex').slice(0, 20);
}

export function clickFromRequest(req, salt) {
  const ua = String(req.headers['user-agent'] ?? '');
  const bot = isBot(ua);
  const { browser, os, device } = parseUserAgent(ua);
  return {
    ts: Date.now(),
    visitor: visitorId(req, salt),
    country: parseCountry(req.headers, req.headers['accept-language']),
    referrer: hostFromReferrer(req.headers.referer ?? req.headers.referrer ?? ''),
    ua: ua.slice(0, 400),
    device,
    browser,
    os,
    isBot: bot
  };
}

export function deviceLabel(device) {
  if (device === 'bot') return 'Bot';
  if (device === 'mobile') return 'Mobile';
  if (device === 'tablet') return 'Tablet';
  return 'Desktop';
}
