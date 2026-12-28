/**
 * The signature pad, on both signing screens: what a signer draws, types,
 * uploads or saved before, and the image handed over for the signed document.
 *
 * jsdom has no 2D canvas, so this file gives it one that keeps which pixels
 * carry ink. An exported image is then the ink itself, and a test can read
 * what would be printed: its size, its colour and whether it is empty.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@/test/utils';
import * as Dialog from '@radix-ui/react-dialog';
import { SignatureCanvas } from '../SignatureCanvas';
import { ESignAdopt } from '../../../site/sections/ESignAdopt';

// ── A canvas that remembers its ink ─────────────────────────────────────────

interface Bitmap {
  width: number;
  height: number;
  /** "x,y" of every inked pixel, with its colour. */
  ink: Map<string, string>;
}
const bitmaps = new WeakMap<HTMLCanvasElement, Bitmap>();
const bitmapOf = (canvas: HTMLCanvasElement) => {
  if (!bitmaps.has(canvas)) bitmaps.set(canvas, { width: 300, height: 150, ink: new Map() });
  return bitmaps.get(canvas)!;
};

function fakeContext(canvas: HTMLCanvasElement) {
  const bitmap = bitmapOf(canvas);
  const put = (x: number, y: number, colour: string) => {
    const [px, py] = [Math.round(x), Math.round(y)];
    if (px >= 0 && py >= 0 && px < bitmap.width && py < bitmap.height)
      bitmap.ink.set(`${px},${py}`, colour);
  };
  let path: [number, number][] = [];
  return {
    strokeStyle: '#000000',
    fillStyle: '#000000',
    globalCompositeOperation: 'source-over',
    scale() {},
    save() {},
    restore() {
      this.globalCompositeOperation = 'source-over';
    },
    setTransform() {},
    setLineDash() {},
    clearRect: () => bitmap.ink.clear(),
    beginPath: () => {
      path = [];
    },
    moveTo: (x: number, y: number) => path.push([x, y]),
    lineTo: (x: number, y: number) => path.push([x, y]),
    stroke() {
      for (let i = 1; i < path.length; i++) {
        const [[ax, ay], [bx, by]] = [path[i - 1]!, path[i]!];
        const steps = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay)));
        for (let s = 0; s <= steps; s++)
          put(ax + ((bx - ax) * s) / steps, ay + ((by - ay) * s) / steps, this.strokeStyle);
      }
    },
    /** Each letter is a 10 x 20 block standing on the baseline. */
    fillText(text: string, centre: number, baseline: number) {
      const left = centre - (text.length * 10) / 2;
      for (let x = 0; x < text.length * 10; x++)
        for (let y = 0; y < 20; y++) put(left + x, baseline - y, this.fillStyle);
    },
    fillRect() {
      if (this.globalCompositeOperation !== 'source-in') return;
      for (const key of bitmap.ink.keys()) bitmap.ink.set(key, this.fillStyle);
    },
    getImageData(_x: number, _y: number, w: number, h: number) {
      const data = new Uint8ClampedArray(w * h * 4);
      for (const key of bitmap.ink.keys()) {
        const [x, y] = key.split(',').map(Number) as [number, number];
        data[(y * w + x) * 4 + 3] = 255;
      }
      return { data };
    },
    drawImage(source: HTMLCanvasElement | HTMLImageElement, ...at: number[]) {
      if (!(source instanceof HTMLCanvasElement)) return put(0, 0, 'picture');
      // As a browser does.
      if (!source.width || !source.height)
        throw new DOMException(
          'The image argument is a canvas element with a width or height of 0.',
        );
      const [sx, sy] = at.length === 8 ? [at[0]!, at[1]!] : [0, 0];
      for (const [key, colour] of bitmapOf(source).ink) {
        const [x, y] = key.split(',').map(Number) as [number, number];
        put(x - sx, y - sy, colour);
      }
    },
  };
}

/** What an exported image holds. */
function printed(dataUrl: string) {
  const { width, height, ink } = JSON.parse(atob(dataUrl.split(',')[1]!)) as {
    width: number;
    height: number;
    ink: [string, string][];
  };
  return { width, height, inked: ink.length, colours: [...new Set(ink.map(([, c]) => c))] };
}

/** The pad's size on the screen; a test turns the phone by changing it. */
let pad = { width: 300, height: 200 };

beforeEach(() => {
  pad = { width: 300, height: 200 };
  const contexts = new WeakMap<HTMLCanvasElement, ReturnType<typeof fakeContext>>();
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (
    this: HTMLCanvasElement,
  ) {
    if (!contexts.has(this)) contexts.set(this, fakeContext(this));
    return contexts.get(this) as never;
  });
  vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockImplementation(function (
    this: HTMLCanvasElement,
    type = 'image/png',
  ) {
    const { width, height, ink } = bitmapOf(this);
    return `data:${type};base64,${btoa(JSON.stringify({ width, height, ink: [...ink] }))}`;
  });
  vi.spyOn(HTMLCanvasElement.prototype, 'getBoundingClientRect').mockImplementation(
    () => ({ left: 0, top: 0, ...pad }) as DOMRect,
  );
  // Setting a canvas's width or height empties it, as in a browser.
  for (const side of ['width', 'height'] as const) {
    vi.spyOn(HTMLCanvasElement.prototype, side, 'get').mockImplementation(function (
      this: HTMLCanvasElement,
    ) {
      return bitmapOf(this)[side];
    });
    vi.spyOn(HTMLCanvasElement.prototype, side, 'set').mockImplementation(function (
      this: HTMLCanvasElement,
      value: number,
    ) {
      bitmapOf(this)[side] = Math.trunc(value);
      bitmapOf(this).ink.clear();
    });
  }
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

// ── The two pads ────────────────────────────────────────────────────────────

interface Pad {
  type?: 'signature' | 'initials';
  saved?: string | null;
  onSave: (image: string) => void;
}
const LivePad = ({ type = 'signature', saved = null, onSave }: Pad) => (
  <SignatureCanvas
    type={type}
    savedSignature={saved}
    savedInitials={saved}
    signerName="Ann Example"
    onSave={onSave}
    onCancel={vi.fn()}
  />
);
const NavigatorPad = ({ type = 'signature', saved = null, onSave }: Pad) => (
  <Dialog.Root open>
    <Dialog.Content>
      <ESignAdopt
        type={type}
        title="Adopt"
        description="Your mark"
        savedSignature={saved}
        savedInitials={saved}
        signerName="Ann Example"
        onSave={onSave}
        onCancel={vi.fn()}
      />
    </Dialog.Content>
  </Dialog.Root>
);

const canvas = () => document.querySelector('canvas')!;
const adopt = () => screen.getByRole('button', { name: /^adopt /i }) as HTMLButtonElement;
const go = (name: RegExp) => {
  const tab = screen.getByRole('tab', { name });
  // The live pad's tabs switch on mouse-down; the redesign's on click.
  fireEvent.mouseDown(tab);
  fireEvent.click(tab);
};
const stroke = (...points: [number, number][]) => {
  const at = ([clientX, clientY]: [number, number]) => ({ clientX, clientY });
  fireEvent.mouseDown(canvas(), at(points[0]!));
  for (const point of points.slice(1)) fireEvent.mouseMove(canvas(), at(point));
  fireEvent.mouseUp(canvas());
};
const choose = (file: File) =>
  fireEvent.change(document.querySelector('input[type="file"]')!, { target: { files: [file] } });
const picture = (type: string, name = 'mark', size = 4) =>
  new File([new Uint8Array(size)], name, { type });

describe.each([
  ['live', LivePad],
  ['Navigator', NavigatorPad],
] as const)('the %s signature pad', (design, Pad) => {
  /** Shows the pad and returns what it has handed over so far. */
  function show(props: Partial<Pad> = {}) {
    const onSave = vi.fn();
    render(<Pad onSave={onSave} {...props} />);
    return onSave;
  }
  const saved = (onSave: ReturnType<typeof vi.fn>) => {
    expect(onSave).toHaveBeenCalledTimes(1);
    return onSave.mock.calls[0]![0] as string;
  };

  it('hands over what was drawn, cropped to the ink', () => {
    const onSave = show();
    expect(adopt().disabled).toBe(true);
    stroke([100, 100], [180, 140]);
    fireEvent.click(adopt());

    const image = printed(saved(onSave));
    // 80 x 40 of ink with a small margin, not the whole 300 x 200 pad.
    expect(image.width).toBeGreaterThanOrEqual(80);
    expect(image.width).toBeLessThan(100);
    expect(image.height).toBeLessThan(60);
    expect(image.colours).toEqual(['#000000']);
  });

  it('draws with a finger as with a mouse', () => {
    const onSave = show();
    fireEvent.touchStart(canvas(), { touches: [{ clientX: 20, clientY: 20 }] });
    fireEvent.touchMove(canvas(), { touches: [{ clientX: 60, clientY: 50 }] });
    fireEvent.touchEnd(canvas());
    fireEvent.click(adopt());
    expect(printed(saved(onSave)).inked).toBeGreaterThan(30);
  });

  it('keeps the drawing when another ink is chosen, and adopts it in that ink', () => {
    const onSave = show();
    stroke([100, 100], [180, 140]);
    fireEvent.click(screen.getByRole('button', { name: 'Use Dark Blue ink' }));
    fireEvent.click(adopt());
    expect(printed(saved(onSave)).colours).toEqual(['#1e3a5f']);
  });

  it('keeps the drawing, and draws under the finger, when the phone is turned', () => {
    const onSave = show();
    stroke([20, 60], [80, 60]);
    pad = { width: 640, height: 200 };
    act(() => void window.dispatchEvent(new Event('resize')));
    // Past the edge of the pad as it was before the turn.
    stroke([400, 60], [500, 60]);
    fireEvent.click(adopt());
    expect(printed(saved(onSave)).width).toBeGreaterThan(470);
  });

  it('draws under the pointer to the edge, though the dialog was still growing at first', () => {
    pad = { width: 285, height: 190 };
    const onSave = show();
    pad = { width: 300, height: 200 };
    stroke([20, 100], [298, 100]);
    fireEvent.click(adopt());
    expect(printed(saved(onSave)).inked).toBe(279);
  });

  it('can be drawn on although it had no size yet when it opened', () => {
    pad = { width: 0, height: 0 };
    const onSave = show();
    pad = { width: 300, height: 200 };
    stroke([100, 100], [180, 140]);
    fireEvent.click(adopt());
    expect(printed(saved(onSave)).inked).toBeGreaterThan(30);
  });

  it('marks a dot where the signer taps, so an i can be dotted', () => {
    const onSave = show();
    stroke([50, 50]);
    fireEvent.click(adopt());
    expect(printed(saved(onSave)).inked).toBeGreaterThan(0);
  });

  it('empties the pad with Clear, and offers nothing to adopt until it is signed again', () => {
    const onSave = show();
    stroke([100, 100], [180, 140]);
    fireEvent.click(screen.getByRole('button', { name: /clear/i }));
    expect(adopt().disabled).toBe(true);
    stroke([10, 10], [20, 10]);
    fireEvent.click(adopt());
    expect(printed(saved(onSave)).width).toBeLessThan(40);
  });

  it('hands over a typed name alone, cropped to its letters', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const onSave = show();
    go(/type/i);
    // The styles have loaded and the name is drawn.
    await act(() => vi.advanceTimersByTimeAsync(2500));
    vi.useRealTimers();
    fireEvent.click(adopt());

    const image = printed(saved(onSave));
    // "Ann Example" is 110 wide here. A guide line across the pad used to be
    // part of the image: it printed, and it made the name come out small.
    expect(image.width).toBeLessThan(130);
    expect(image.colours).toEqual(['#000000']);
  });

  it('never hands over an empty image while the styles are still loading', () => {
    const onSave = show();
    go(/type/i);
    fireEvent.click(adopt());
    expect(printed(saved(onSave)).inked).toBeGreaterThan(0);
  });

  it("starts initials from the signer's name and adopts what is typed over it", () => {
    const onSave = show({ type: 'initials' });
    go(/type/i);
    const typed = screen.getByLabelText('Type your initials') as HTMLInputElement;
    expect(typed.value).toBe('AE');
    fireEvent.change(typed, { target: { value: ' ' } });
    expect(adopt().disabled).toBe(true);
    fireEvent.change(typed, { target: { value: 'ABE' } });
    fireEvent.click(adopt());
    expect(printed(saved(onSave)).inked).toBe(3 * 10 * 20);
  });

  it('offers a saved signature first, and a new one on request', () => {
    const onSave = show({ saved: 'data:image/png;base64,U0FWRUQ=' });
    fireEvent.click(adopt());
    expect(saved(onSave)).toBe('data:image/png;base64,U0FWRUQ=');
    fireEvent.click(screen.getByRole('button', { name: /create new/i }));
    expect(adopt().disabled).toBe(true);
  });

  describe('uploading a picture', () => {
    /** The words a refused picture is answered with. */
    function refusals() {
      const alerted = vi.fn();
      vi.stubGlobal('alert', alerted);
      return async (words: string) => {
        if (design === 'live') await waitFor(() => expect(alerted).toHaveBeenCalledWith(words));
        else expect((await screen.findByRole('alert')).textContent).toBe(words);
        expect(adopt().disabled).toBe(true);
      };
    }

    it('adopts a PNG as it is, and lets the signer take it back', async () => {
      const onSave = show();
      go(/upload/i);
      choose(picture('image/png'));
      expect(await screen.findByAltText('Uploaded signature')).toBeTruthy();
      fireEvent.click(adopt());
      expect(saved(onSave)).toMatch(/^data:image\/png;base64,/);
      fireEvent.click(screen.getByRole('button', { name: /remove/i }));
      expect(adopt().disabled).toBe(true);
    });

    it('refuses a file that is not a picture, and one over 2MB, and says why', async () => {
      const refusedWith = refusals();
      show();
      go(/upload/i);
      choose(picture('application/pdf'));
      await refusedWith('Please upload an image file (PNG, JPG, etc.)');
      choose(picture('image/png', 'big.png', 2 * 1024 * 1024 + 1));
      await refusedWith('Image must be less than 2MB');
    });

    it('turns a WebP into a PNG, which the signed document can hold', async () => {
      vi.stubGlobal('Image', loadedImage(true));
      const onSave = show();
      go(/upload/i);
      choose(picture('image/webp'));
      await screen.findByAltText('Uploaded signature');
      fireEvent.click(adopt());
      expect(saved(onSave)).toMatch(/^data:image\/png;base64,/);
      expect(printed(saved(onSave)).colours).toEqual(['picture']);
    });

    // The signed document ignores the note by which a phone turns its photo.
    it('draws a photo again, the way the screen shows it and no larger than needed', async () => {
      vi.stubGlobal('Image', loadedImage(true, 3000, 4000));
      const onSave = show();
      go(/upload/i);
      choose(picture('image/jpeg'));
      await screen.findByAltText('Uploaded signature');
      fireEvent.click(adopt());
      expect(saved(onSave)).toMatch(/^data:image\/jpeg;base64,/);
      expect(printed(saved(onSave))).toEqual({
        width: 1200,
        height: 1600,
        inked: 1,
        colours: ['picture'],
      });
    });

    it.each(['image/webp', 'image/jpeg'])('says so when the %s cannot be read', async (type) => {
      vi.stubGlobal('Image', loadedImage(false));
      const refusedWith = refusals();
      show();
      go(/upload/i);
      choose(picture(type));
      await refusedWith('That image could not be read. Please upload a PNG or JPG.');
    });
  });
});

/** An Image that loads (or fails) the moment its source is set. */
function loadedImage(loads: boolean, width = 40, height = 20) {
  return class {
    naturalWidth = width;
    naturalHeight = height;
    onload: (() => void) | null = null;
    onerror: (() => void) | null = null;
    set src(_: string) {
      queueMicrotask(() => (loads ? this.onload : this.onerror)?.());
    }
  };
}
