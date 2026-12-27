import { useState } from 'react';

import { toast } from 'sonner';
import { ConfirmDialog } from '../../publications';

// Custom Hooks
import { useAIChat, useClientSearch } from '../hooks';

// Components
import { ChatHistory, ChatInput, ClientSelector, ApiKeyWarning } from './';

// Utils
import { copyToClipboard } from '../utils';
import { VASCO_CLIENT_STARTERS, VASCO_TEAM_STARTERS } from '../constants';
import { DsButton, ErrorState } from '../../../layout/page';

/**
 * Ask Vasco for the team: the practice co-pilot.
 *
 * One conversation that can read the book, the asker's day and any client.
 * Pinning a client is optional: Vasco finds a client named in a question on
 * its own, and pinning one simply makes every question about them.
 *
 * @example
 * <AskAIInterface />
 */
export function AskAIInterface() {
  // Local state
  const [input, setInput] = useState('');
  const [showClearConfirm, setShowClearConfirm] = useState(false);

  // ============================================================================
  // Custom Hooks
  // ============================================================================

  // AI Chat hook
  const {
    messages,
    isLoading,
    streamingContent,
    streamingStatus,
    error: chatError,
    sendMessage,
    clearChat,
    apiKeyStatus,
    isConfigured,
    loadError,
    retryLoad,
  } = useAIChat({
    autoLoadHistory: true,
    maxHistoryLength: 20,
  });

  // Client search hook
  const {
    searchTerm,
    setSearchTerm,
    results,
    isSearching,
    searchFailed,
    retrySearch,
    selectedClient,
    selectClient,
  } = useClientSearch();

  // ============================================================================
  // Event Handlers
  // ============================================================================

  /**
   * Handle message submission
   */
  const handleSubmit = async (preset?: string) => {
    const question = preset ?? input;
    if (!question.trim() || isLoading) return;

    try {
      // Clear the box as the question goes, so the answer streams under an empty input.
      if (!preset) setInput('');
      await sendMessage(question, selectedClient?.user_id);
    } catch (error) {
      if (!preset) setInput(question);
      console.error('Failed to send message:', error);
      toast.error('Failed to send message');
    }
  };

  /**
   * Handle clear chat
   */
  const handleConfirmClearChat = async () => {
    try {
      setShowClearConfirm(false);
      await clearChat();
      toast.success('Chat history cleared');
    } catch (error) {
      console.error('Failed to clear chat:', error);
      toast.error('Failed to clear chat history');
    }
  };

  /**
   * Handle message copy
   */
  const handleCopy = async (content: string) => {
    const success = await copyToClipboard(content);
    if (success) {
      toast.success('Copied to clipboard');
    } else {
      toast.error('Failed to copy');
    }
  };

  // Starters show until the conversation has begun (the greeting is message one).
  const starters = selectedClient ? VASCO_CLIENT_STARTERS : VASCO_TEAM_STARTERS;
  const showStarters = isConfigured && !isLoading && messages.length <= 1;

  // ============================================================================
  // Render
  // ============================================================================

  // A failed status or history load is the shared error — never the
  // "API key needs to be updated" warning, which is only for a key the server
  // reports as missing or invalid.
  if (loadError) {
    return (
      <ErrorState
        title="Unable to load Ask Vasco"
        onRetry={retryLoad}
        details={loadError.message}
      />
    );
  }

  return (
    <div className="space-y-6">
      <section className="ds-card flex h-[640px] flex-col overflow-hidden sm:h-[720px]">
        {/* AE-Vasco: client context and Clear chat in the card's header strip */}
        <div className="ds-card-h">
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
            <ClientSelector
              searchTerm={searchTerm}
              onSearchChange={setSearchTerm}
              results={results}
              isSearching={isSearching}
              searchFailed={searchFailed}
              onRetrySearch={retrySearch}
              selectedClient={selectedClient}
              onSelectClient={selectClient}
              placeholder="Pin a client (optional)"
            />
            <span className="ds-meta hidden lg:inline">
              {selectedClient
                ? 'Every question is about this client until you clear them'
                : 'Ask about the book, your day or any client by name'}
            </span>
          </div>
          <DsButton
            size="sm"
            variant="ghost"
            onClick={() => setShowClearConfirm(true)}
            disabled={isLoading}
          >
            Clear chat
          </DsButton>
        </div>

        <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden bg-[#fbfaf7]">
          {/* API Key Warning */}
          <div className="flex-none px-4 empty:hidden [&:has(>*)]:pt-2">
            <ApiKeyWarning status={apiKeyStatus} />
          </div>

          {/* Chat History Area */}
          <div className="flex-1 overflow-hidden flex flex-col relative p-4">
            <ChatHistory
              messages={messages}
              isLoading={isLoading}
              streamingContent={streamingContent}
              streamingStatus={streamingStatus}
              error={chatError}
              onCopy={handleCopy}
              autoScroll={true}
            />
          </div>

          {showStarters && (
            <div
              className="flex flex-none flex-wrap gap-2 px-4 pb-3"
              role="group"
              aria-label="Suggested questions"
            >
              {starters.map((starter) => (
                <button
                  key={starter}
                  type="button"
                  onClick={() => void handleSubmit(starter)}
                  className="rounded-full border border-nw-line bg-white px-3 py-1.5 text-xs text-nw-ink transition-colors hover:border-nw-violet hover:text-nw-violet-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-nw-violet/60"
                >
                  {starter}
                </button>
              ))}
            </div>
          )}

          {/* Input Area */}
          <div className="flex-none border-t border-nw-line bg-white px-3.5 py-3">
            <ChatInput
              value={input}
              onChange={setInput}
              onSubmit={() => void handleSubmit()}
              isLoading={isLoading}
              disabled={!isConfigured}
              placeholder={
                isConfigured
                  ? 'Ask about the book, your day or a client...'
                  : 'API key required to send messages'
              }
              maxLength={4000}
            />
          </div>
        </div>
      </section>

      <ConfirmDialog
        isOpen={showClearConfirm}
        onClose={() => setShowClearConfirm(false)}
        onConfirm={handleConfirmClearChat}
        title="Clear chat history?"
        description="This removes the conversation from this screen. It cannot be undone."
        confirmLabel="Clear history"
        cancelLabel="Cancel"
        variant="danger"
      />
    </div>
  );
}
