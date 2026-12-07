import { describe, expect, it } from 'vitest';
import { parseUserAgent } from '../userAgentInfo';

const CASES: Array<[label: string, agent: string, expected: ReturnType<typeof parseUserAgent>]> = [
  [
    'Chrome on Windows',
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
    { browser: 'Chrome', browserVersion: '126', os: 'Windows', device: 'desktop' },
  ],
  [
    'Edge, which also says Chrome',
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36 Edg/126.0.2592.87',
    { browser: 'Edge', browserVersion: '126', os: 'Windows', device: 'desktop' },
  ],
  [
    'Safari on an iPhone',
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1',
    { browser: 'Safari', browserVersion: '17', os: 'iOS', device: 'mobile' },
  ],
  [
    'Chrome on an iPhone',
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/126.0.6478.153 Mobile/15E148 Safari/604.1',
    { browser: 'Chrome', browserVersion: '126', os: 'iOS', device: 'mobile' },
  ],
  [
    'Safari on a Mac',
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15',
    { browser: 'Safari', browserVersion: '17', os: 'macOS', device: 'desktop' },
  ],
  [
    'Firefox on Linux',
    'Mozilla/5.0 (X11; Linux x86_64; rv:127.0) Gecko/20100101 Firefox/127.0',
    { browser: 'Firefox', browserVersion: '127', os: 'Linux', device: 'desktop' },
  ],
  [
    'Chrome on an Android phone',
    'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36',
    { browser: 'Chrome', browserVersion: '126', os: 'Android', device: 'mobile' },
  ],
  [
    'an Android tablet, which leaves out Mobile',
    'Mozilla/5.0 (Linux; Android 13; SM-X710) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
    { browser: 'Chrome', browserVersion: '126', os: 'Android', device: 'tablet' },
  ],
  [
    'Samsung Internet',
    'Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/25.0 Chrome/121.0.0.0 Mobile Safari/537.36',
    { browser: 'Samsung Internet', browserVersion: '25', os: 'Android', device: 'mobile' },
  ],
  [
    'an in-app browser',
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 337.0.0',
    { browser: 'Other (in-app)', browserVersion: '', os: 'iOS', device: 'mobile' },
  ],
];

describe('parseUserAgent', () => {
  it.each(CASES)('reads %s', (_label, agent, expected) => {
    expect(parseUserAgent(agent)).toEqual(expected);
  });

  it('answers Unknown for a missing agent', () => {
    expect(parseUserAgent(undefined)).toEqual({
      browser: 'Unknown',
      browserVersion: '',
      os: 'Unknown',
      device: 'unknown',
    });
    expect(parseUserAgent('   ').browser).toBe('Unknown');
  });
});
