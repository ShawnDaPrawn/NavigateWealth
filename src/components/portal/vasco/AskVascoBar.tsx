/**
 * "Ask Vasco" in the portal navigation (design: `VascoAsk`). Opens with the
 * button or "/" from any page; Enter takes the question to Vasco's page,
 * ready to send, and a few words find the portal page they name.
 *
 * Guidelines refs: §8.7, §8.8 (44px), §24 (Vasco answers only on its page)
 */
import { useEffect, useId, useState, type KeyboardEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { ArrowRight, Compass, MessageCircleQuestion, X } from 'lucide-react';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '../../ui/dialog';
import {
  ASK_LIMIT,
  askVascoPath,
  matchDestinations,
  opensAskVasco,
  questionsFor,
} from './askVasco';

const CHOICE =
  'flex min-h-[44px] w-full items-center gap-3 rounded-md px-3 text-left text-sm text-gray-800 hover:bg-[#f5f3ff] focus-visible:bg-[#f5f3ff]';

export function AskVascoBar() {
  const location = useLocation();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [question, setQuestion] = useState('');
  const listId = useId();
  const onVascoPage = location.pathname.startsWith('/ai-advisor');

  useEffect(() => {
    if (onVascoPage) return;
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (!opensAskVasco(event)) return;
      event.preventDefault();
      setOpen(true);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onVascoPage]);

  if (onVascoPage) return null;

  const close = () => {
    setOpen(false);
    setQuestion('');
  };
  const ask = (text: string) => {
    if (!text.trim()) return;
    close();
    navigate(askVascoPath(text));
  };
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      ask(question);
    }
  };

  const questions = questionsFor(location.pathname);
  const destinations = matchDestinations(question);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Ask Vasco about your money"
        aria-keyshortcuts="/"
        className="hidden min-h-[44px] min-w-[44px] max-w-[320px] flex-[0_1_320px] items-center gap-2.5 overflow-hidden rounded border border-[#b9b2a4] bg-[#fbfaf7] pr-2 pl-3 text-left text-[14px] whitespace-nowrap text-[#5e6676] hover:border-[#8c8577] hover:text-[#3d4556] lg:flex"
      >
        <Compass aria-hidden="true" className="h-[18px] w-[18px] shrink-0 text-[#6d28d9]" />
        <span className="min-w-0 truncate">Ask Vasco about your money</span>
        <kbd
          aria-hidden="true"
          className="ml-auto rounded-[3px] border border-[#e2ddd3] bg-white px-1.5 text-[11px] leading-4 font-medium text-[#5e6676]"
        >
          /
        </kbd>
      </button>

      <Dialog open={open} onOpenChange={(next) => (next ? setOpen(true) : close())}>
        <DialogContent hideCloseButton className="top-[10%] max-w-xl translate-y-0 gap-0 p-0">
          <DialogTitle className="sr-only">Ask Vasco</DialogTitle>
          <DialogDescription className="sr-only">
            Ask a question about your plan, or type a few words to find a page. Press Enter to ask,
            Escape to close.
          </DialogDescription>
          <div className="flex items-center gap-2 border-b border-gray-200 px-3">
            <Compass aria-hidden="true" className="h-5 w-5 shrink-0 text-[#6d28d9]" />
            <input
              autoFocus
              role="combobox"
              aria-label="Ask Vasco"
              aria-expanded={destinations.length > 0}
              aria-controls={listId}
              aria-autocomplete="list"
              maxLength={ASK_LIMIT}
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              onKeyDown={onKeyDown}
              placeholder="Ask Vasco anything about your plan"
              className="min-h-[44px] min-w-0 flex-1 bg-transparent py-3 text-base text-gray-900 outline-none placeholder:text-gray-500"
            />
            <DialogClose
              aria-label="Close"
              className="inline-flex size-[44px] shrink-0 items-center justify-center rounded text-gray-500 hover:bg-gray-100"
            >
              <X aria-hidden="true" className="h-4 w-4" />
            </DialogClose>
          </div>

          <div className="flex max-h-[60vh] flex-col gap-4 overflow-y-auto p-3">
            {question.trim() && (
              <button type="button" className={CHOICE} onClick={() => ask(question)}>
                <MessageCircleQuestion aria-hidden="true" className="h-4 w-4 text-[#6d28d9]" />
                <span className="min-w-0 flex-1 wrap-anywhere">
                  Ask Vasco: <span className="font-medium">{question.trim()}</span>
                </span>
                <span aria-hidden="true" className="text-xs text-gray-500">
                  Enter
                </span>
              </button>
            )}

            {destinations.length > 0 && (
              <section className="flex flex-col gap-1">
                <h2 className="px-3 text-xs font-medium uppercase tracking-wide text-gray-500">
                  Go to
                </h2>
                <ul id={listId} aria-label="Go to" className="flex flex-col">
                  {destinations.map((d) => (
                    <li key={d.path}>
                      <Link to={d.path} onClick={close} className={CHOICE}>
                        <span className="min-w-0 flex-1">{d.label}</span>
                        <ArrowRight aria-hidden="true" className="h-4 w-4 text-gray-400" />
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            <section className="flex flex-col gap-1">
              <h2 className="px-3 text-xs font-medium uppercase tracking-wide text-gray-500">
                Ask about this page
              </h2>
              <ul className="flex flex-col">
                {questions.map((q) => (
                  <li key={q}>
                    <button type="button" className={CHOICE} onClick={() => ask(q)}>
                      {q}
                    </button>
                  </li>
                ))}
              </ul>
            </section>

            <p className="px-3 pb-1 text-xs text-gray-500">
              Vasco explains and models from your own plan. Advice comes from your adviser.
            </p>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
