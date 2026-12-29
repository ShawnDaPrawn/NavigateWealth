import { describe, expect, it } from 'vitest';
import { emailText } from '../emailText';
import { renderEmailLayout } from '../emailLayout';

describe('emailText', () => {
  it('gives each paragraph, list entry and line its own line', () => {
    expect(
      emailText(
        '<p>Good day Bongani, please bring:</p><ul><li>Your ID</li><li>Your payslip &amp; tax number</li></ul><p>Regards<br>Thandi</p>',
      ),
    ).toBe(
      'Good day Bongani, please bring:\n\n- Your ID\n- Your payslip & tax number\n\nRegards\nThandi',
    );
  });

  it('counts the entries of a numbered list, each list from 1', () => {
    expect(
      emailText(
        '<ol><li>Open<ul><li>by hand</li></ul></li><li>Sign</li></ol><p>Then:</p><ol><li>Send</li></ol>',
      ),
    ).toBe('1. Open\n- by hand\n2. Sign\n\nThen:\n\n1. Send');
  });

  it('puts the address of a link after its words, and only where the words are not the address', () => {
    expect(
      emailText('<a href="https://example.test/a?b=1&amp;c=2" class="x"><b>Sign in</b></a>'),
    ).toBe('Sign in: https://example.test/a?b=1&c=2');
    expect(emailText("<a class='x' href='https://www.example.test/'>example.test</a>")).toBe(
      'example.test',
    );
    expect(emailText('<a href="tel:+27126672505">+27 12 667 2505</a>')).toBe('+27 12 667 2505');
    expect(emailText('<a href="https://example.test"><img src="logo.png"></a>Hello')).toBe('Hello');
  });

  it('leaves out what a reader never sees', () => {
    expect(
      emailText(
        '<head><title>Title</title><!--[if mso]><xml><o:PixelsPerInch>96</o:PixelsPerInch></xml><![endif]--><style>p{}</style></head>' +
          '<div style="display:none;max-height:0">Preheader&#8199;&#65279;&#847; </div><script>x()</script>' +
          '<!--[if !mso]><!--><p>Seen</p><!--<![endif]-->',
      ),
    ).toBe('Seen');
  });

  it('writes signs as signs, and keeps an unknown one', () => {
    expect(emailText('O&#039;Quote &lt;b&gt; &rarr; 5&nbsp;000 &unknown;')).toBe(
      "O'Quote <b> → 5 000 &unknown;",
    );
  });

  it('keeps words apart that stood in two cells, and together that were only half bold', () => {
    expect(emailText('<table><tr><td>Service</td><td>Estate</td></tr></table><b>Good</b>day')).toBe(
      'Service Estate\n\nGoodday',
    );
  });
});

describe('the text of an email in the layout', () => {
  const text = emailText(
    renderEmailLayout({
      title: 'Quote request received',
      preheader: 'We are preparing your quote',
      greeting: 'Dear Palesa,',
      bodyHtml: '<p>Thank you.</p>',
      buttonUrl: 'https://example.test/portal?x=1',
      buttonLabel: 'Open your portal',
      unsubscribeUrl: 'https://example.test/stop',
    }),
  );

  it('starts with the title and the message, not with the masthead', () => {
    expect(text.split('\n').filter(Boolean).slice(0, 4)).toEqual([
      'Quote request received',
      'Dear Palesa,',
      'Thank you.',
      'Open your portal: https://example.test/portal?x=1',
    ]);
  });

  it('names the address of the button once', () => {
    expect(text.split('https://example.test/portal')).toHaveLength(2);
  });

  it('keeps the legal line and the way out', () => {
    expect(text).toContain('is an authorised Financial Services Provider (FSP No. 54606)');
    expect(text).toContain('Unsubscribe: https://example.test/stop');
    expect(text).not.toMatch(/&#|&nbsp;|\{\{|<\/?\w/);
  });
});
