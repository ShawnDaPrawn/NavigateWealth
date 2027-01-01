/**
 * A picture in its platform's own shape, never cropped, and low enough that the
 * actions under it stay in view.
 */
import type { CSSProperties, ReactNode, RefObject } from 'react';

interface PictureFrameProps {
  size: { width: number; height: number };
  children: ReactNode;
}

export function PictureFrame({ size, children }: PictureFrameProps) {
  const style: CSSProperties = {
    aspectRatio: `${size.width} / ${size.height}`,
    width: `min(100%, calc(62dvh * ${(size.width / size.height).toFixed(4)}))`,
  };
  return (
    <div
      style={style}
      className="relative mx-auto flex items-center justify-center overflow-hidden rounded-[4px] border border-nw-line bg-nw-paper-3"
    >
      {children}
    </div>
  );
}

interface PictureViewProps {
  url: string;
  alt: string;
  canvasRef: RefObject<HTMLCanvasElement>;
  /** The canvas carries the picture with its words; until it does, the plain one shows. */
  showCanvas: boolean;
}

/** The picture, or the canvas that carries it with its words. */
export function PictureView({ url, alt, canvasRef, showCanvas }: PictureViewProps) {
  return (
    <>
      <canvas
        ref={canvasRef}
        role="img"
        aria-label={alt}
        hidden={!showCanvas}
        className="h-full w-full"
      />
      {!showCanvas && <img src={url} alt={alt} className="h-full w-full object-contain" />}
    </>
  );
}
