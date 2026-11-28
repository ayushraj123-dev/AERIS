import React, { useEffect, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { Radar, Send, ShieldAlert, Terminal, Trash2, User } from 'lucide-react';
import { useAeris } from '@/context/AerisContext';
import { cn } from '@/lib/utils';
import {
  AERIS_SPRING,
  LivePulse,
  StaggerItem,
  StaggerSection,
} from '@/components/ui/motion';
import { Badge, Button, Input, Surface } from '@/components/ui/primitives';

const QUICK_PROMPTS = [
  {
    code: '01',
    title: 'Ventilation Timing',
    prompt: 'Should we open windows for fresh air right now?',
  },
  {
    code: '02',
    title: 'Child Outdoor Window',
    prompt: 'Is it safe for my child to play outside during our evening window?',
  },
  {
    code: '03',
    title: 'Low-Cost Indoor Air',
    prompt: 'What is the best low-cost way to reduce indoor PM2.5 tonight?',
  },
  {
    code: '04',
    title: 'Morning Commute',
    prompt: 'How should I adjust my morning commute based on today’s AQI?',
  },
];

function renderInlineBold(text: string): React.ReactNode {
  const parts = text.split(/\*\*(.+?)\*\*/g);
  if (parts.length === 1) return text;
  return parts.map((part, index) =>
    index % 2 === 1 ? (
      <strong key={index} className="font-semibold">
        {part}
      </strong>
    ) : (
      <React.Fragment key={index}>{part}</React.Fragment>
    )
  );
}

export function ChatModule() {
  const {
    structuredContext,
    chatMessages,
    sendingChat,
    sendChatMessage,
    clearChat,
  } = useAeris();
  const [input, setInput] = useState('');
  const endRef = useRef<HTMLDivElement | null>(null);
  const prefersReduced = useReducedMotion();

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [chatMessages, sendingChat]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!input.trim() || sendingChat) return;
    const text = input;
    setInput('');
    await sendChatMessage(text);
  }

  return (
    <StaggerSection className="space-y-5 max-w-4xl mx-auto">
      <StaggerItem>
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 pb-4 border-b border-[#D3DCE8]">
          <div>
            <div className="font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-[#0284C7] mb-1.5">
              Grounded Conversational Intelligence
            </div>
            <h1 className="font-[var(--font-display)] text-3xl sm:text-4xl font-bold tracking-tight text-[#0E1726]">
              AERIS Intelligence
            </h1>
            <p className="text-sm text-[#334155] mt-1.5">
              Answers constrained strictly to live telemetry, timestamps, and your household profile.
            </p>
          </div>
          {chatMessages.length > 0 && (
            <Button variant="ghost" size="sm" onClick={clearChat}>
              <Trash2 className="h-3.5 w-3.5" />
              New Thread
            </Button>
          )}
        </div>
      </StaggerItem>

      {/* Active Grounding Ribbon */}
      {structuredContext && (
        <StaggerItem>
          <div className="flex flex-wrap items-center gap-2 text-xs text-[#334155]">
            <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.08em] text-[#0284C7] flex items-center gap-1.5 mr-1">
              <Radar className="h-3.5 w-3.5" />
              Context attached:
            </span>
            <Badge variant="outline">{structuredContext.location.name}</Badge>
            <Badge variant="cyan">
              US AQI {structuredContext.environmentalData.usAqi ?? 'N/A'} (
              {structuredContext.environmentalData.primaryProvenance})
            </Badge>
            <Badge variant="outline">
              {structuredContext.userPreferences.commuteMode.replace('_', ' ')}
            </Badge>
            <Badge variant="outline">
              {structuredContext.availableResources.budgetConstraint} budget
            </Badge>
          </div>
        </StaggerItem>
      )}

      {/* Kinetic Dialogue Stream */}
      <StaggerItem>
        <Surface
          variant="elevated"
          className="flex flex-col min-h-[480px] max-h-[660px] overflow-hidden"
        >
          <div className="flex-1 overflow-y-auto px-5 py-5 space-y-5 bg-[#F7FAFD]">
            {chatMessages.length === 0 ? (
              <div className="py-10 space-y-6 max-w-2xl mx-auto">
                <div className="text-center space-y-2.5">
                  <div className="h-12 w-12 rounded-2xl bg-[#1D4ED8] text-white flex items-center justify-center mx-auto shadow-[0_8px_20px_rgba(29,78,216,0.24)]">
                    <Radar className="h-6 w-6" />
                  </div>
                  <h2 className="font-[var(--font-display)] text-xl font-bold tracking-tight text-[#0E1726]">
                    Ask about today’s air quality or household plan
                  </h2>
                  <p className="text-xs text-[#64748B] max-w-md mx-auto leading-relaxed">
                    Non-diagnostic public-health guidance. AERIS cites observed figures and states uncertainty explicitly.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {QUICK_PROMPTS.map((item) => (
                    <button
                      key={item.title}
                      type="button"
                      onClick={() => void sendChatMessage(item.prompt)}
                      disabled={!structuredContext || sendingChat}
                      className="rounded-xl border border-[#D3DCE8] bg-white hover:border-[#0284C7] hover:-translate-y-0.5 shadow-[0_2px_10px_rgba(14,23,38,0.04)] hover:shadow-[0_8px_20px_rgba(2,132,199,0.12)] px-4 py-3.5 text-left transition-all cursor-pointer disabled:opacity-45 disabled:hover:translate-y-0"
                    >
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-[10px] font-bold text-[#075985] bg-[#E0F2FE] px-2 py-0.5 rounded-full tabular-nums">
                          {item.code}
                        </span>
                        <span className="text-xs font-bold text-[#0E1726]">
                          {item.title}
                        </span>
                      </div>
                      <div className="text-xs text-[#334155] mt-1.5 leading-snug">
                        {item.prompt}
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              chatMessages.map((msg) => (
                <motion.div
                  key={msg.id}
                  initial={prefersReduced ? false : { opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={prefersReduced ? { duration: 0 } : AERIS_SPRING}
                  className={cn(
                    'flex gap-3',
                    msg.role === 'user' ? 'justify-end' : 'justify-start'
                  )}
                >
                  {msg.role === 'assistant' && (
                    <div className="h-8 w-8 rounded-xl bg-[#E0F2FE] border border-[#0EA5E9]/40 flex items-center justify-center shrink-0 mt-0.5">
                      <Terminal className="h-4 w-4 text-[#0284C7]" />
                    </div>
                  )}

                  <div
                    className={cn(
                      'max-w-[85%] rounded-2xl px-4 py-3.5 text-sm space-y-3',
                      msg.role === 'user'
                        ? 'bg-[#1D4ED8] border border-[#1D4ED8] text-white shadow-[0_6px_18px_rgba(29,78,216,0.2)]'
                        : 'bg-white border border-[#D3DCE8] border-l-4 border-l-[#0EA5E9] text-[#0E1726] shadow-[0_4px_14px_rgba(14,23,38,0.05)]'
                    )}
                  >
                    <p className="leading-relaxed whitespace-pre-wrap">
                      {msg.role === 'assistant' ? renderInlineBold(msg.content) : msg.content}
                    </p>

                    {msg.structured && (
                      <div className="pt-2.5 border-t border-[#E2EAF3] space-y-1.5 text-xs">
                        {msg.structured.confidenceOrUncertainty && (
                          <div className="flex items-start gap-1.5 text-[#D97706] font-medium">
                            <ShieldAlert className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                            <span>{renderInlineBold(msg.structured.confidenceOrUncertainty)}</span>
                          </div>
                        )}
                        {msg.structured.alternativeAction && (
                          <div className="text-[#059669]">
                            <span className="font-semibold">Alternative: </span>
                            {renderInlineBold(msg.structured.alternativeAction)}
                          </div>
                        )}
                        {msg.structured.relevantDataReferences &&
                          msg.structured.relevantDataReferences.length > 0 && (
                            <div className="text-[#64748B] font-mono text-[11px] pt-0.5">
                              Sources: {msg.structured.relevantDataReferences.join(' · ')}
                            </div>
                          )}
                      </div>
                    )}
                  </div>

                  {msg.role === 'user' && (
                    <div className="h-8 w-8 rounded-xl bg-[#0E1726] border border-[#0E1726] flex items-center justify-center shrink-0 mt-0.5">
                      <User className="h-4 w-4 text-white" />
                    </div>
                  )}
                </motion.div>
              ))
            )}

            {sendingChat && (
              <div className="flex items-center gap-2.5 font-mono text-xs font-medium text-[#0284C7] px-1">
                <LivePulse color="#0EA5E9" />
                Evaluating atmospheric telemetry and household profile...
              </div>
            )}
            <div ref={endRef} />
          </div>

          <form
            onSubmit={handleSubmit}
            className="p-3.5 border-t border-[#D3DCE8] bg-white flex items-center gap-2.5"
          >
            <Input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask AERIS about today's air quality, commute, or indoor setup..."
              aria-label="Message AERIS Intelligence"
              disabled={!structuredContext || sendingChat}
            />
            <Button type="submit" disabled={!structuredContext || sendingChat || !input.trim()}>
              <Send className="h-4 w-4" />
              <span className="hidden sm:inline">Send</span>
            </Button>
          </form>
        </Surface>
      </StaggerItem>
    </StaggerSection>
  );
}
