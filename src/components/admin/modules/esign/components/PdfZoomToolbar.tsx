import { Maximize, Minimize, ZoomIn, ZoomOut } from 'lucide-react';
import { Button } from '../../../../ui/button';
import type { usePdfZoom } from './usePdfZoom';

interface Props {
  controls: Pick<
    ReturnType<typeof usePdfZoom>,
    'zoom' | 'fitMode' | 'handleZoomIn' | 'handleZoomOut' | 'handleFitToWidth'
  >;
  pageCount: number;
  isFullScreen: boolean;
  onToggleFullScreen?: () => void;
}

export function PdfZoomToolbar({ controls, pageCount, isFullScreen, onToggleFullScreen }: Props) {
  const { zoom, fitMode, handleZoomIn, handleZoomOut, handleFitToWidth } = controls;
  return (
    <div className="absolute bottom-6 left-1/2 -translate-x-1/2 z-50 transition-transform duration-200 translate-y-2 group-hover/viewer:translate-y-0">
      <div className="bg-gray-900/90 backdrop-blur text-white px-4 py-2 rounded-full shadow-2xl flex items-center gap-4 border border-white/10 flex-wrap">
        {/* Zoom controls */}
        <div className="flex items-center gap-2 border-r border-white/20 pr-4 flex-wrap">
          <Button
            variant="ghost"
            size="icon"
            className="h-6 w-6 rounded-full hover:bg-white/20 text-white hover:text-white"
            onClick={handleZoomOut}
            aria-label="Zoom out"
          >
            <ZoomOut className="h-3 w-3" />
          </Button>
          <span className="text-xs font-medium min-w-[4ch] text-center tabular-nums">{zoom}%</span>
          <Button
            variant="ghost"
            size="icon"
            className="h-6 w-6 rounded-full hover:bg-white/20 text-white hover:text-white"
            onClick={handleZoomIn}
            aria-label="Zoom in"
          >
            <ZoomIn className="h-3 w-3" />
          </Button>
        </div>

        {/* Page info + fit controls */}
        <div className="flex items-center gap-2 flex-wrap">
          {pageCount > 0 && (
            <span className="text-xs text-white/60 mr-1">
              {pageCount} pg{pageCount !== 1 ? 's' : ''}
            </span>
          )}
          <Button
            variant="ghost"
            size="sm"
            className={`h-6 px-2 text-xs hover:bg-white/20 text-white hover:text-white ${
              fitMode === 'width' ? 'bg-white/20' : ''
            }`}
            onClick={handleFitToWidth}
            aria-pressed={fitMode === 'width'}
          >
            Fit width
          </Button>
          {onToggleFullScreen && (
            <Button
              variant="ghost"
              size="icon"
              className="h-6 w-6 rounded-full hover:bg-white/20 text-white hover:text-white ml-2"
              onClick={onToggleFullScreen}
              aria-label={isFullScreen ? 'Exit full screen' : 'Enter full screen'}
            >
              {isFullScreen ? <Minimize className="h-3 w-3" /> : <Maximize className="h-3 w-3" />}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
