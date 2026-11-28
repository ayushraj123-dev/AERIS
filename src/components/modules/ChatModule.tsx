import React, { useState } from 'react';
import { motion } from 'framer-motion';
import { Bot, Send, ShieldAlert, Sparkles, Trash2, User } from 'lucide-react';
import { useAeris } from '@/context/AerisContext';
import { Badge, Button, Card, CardContent, CardHeader, CardTitle, Input } from '@/components/ui/primitives';

const QUICK_PROMPTS = [
  'Should we open windows for fresh air right now?',
  'Is it safe for my child to play outside during our evening window?',
  'What is the best low-cost way to reduce indoor PM2.5 tonight?',
  'How should I adjust my morning commute based on today’s AQI?',
];

export function ChatModule() {
  const {
    structuredContext,
    chatMessages,
    sendingChat,
    sendChatMessage,
    clearChat,
  } = useAeris();
  const [input, setInput] = useState('');

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!input.trim() || sendingChat) return;
    const text = input;
    setInput('');
    await sendChatMessage(text);
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.25 }}
      className="space-y-5"
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="font-[var(--font-display)] text-2xl font-bold tracking-tight text-slate-50">
            AERIS AI Assistant
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            Context-grounded answers using your live air telemetry, timestamps, schedule, and household equipment.
          </p>
        </div>
        {chatMessages.length > 0 && (
          <Button variant="ghost" size="sm" onClick={clearChat}>
            <Trash2 className="h-3.5 w-3.5" />
            Clear Chat
          </Button>
        )}
      </div>

      {/* Active Context Grounding Strip */}
      {structuredContext && (
        <div className="rounded-xl border border-slate-800 bg-slate-900/60 px-4 py-2.5 flex flex-wrap items-center gap-2 text-xs text-slate-300">
          <span className="text-teal-300 font-medium flex items-center gap-1.5">
            <Sparkles className="h-3.5 w-3.5" />
            Grounded Context:
          </span>
          <Badge variant="outline">{structuredContext.location.name}</Badge>
          <Badge variant="mint">
            US AQI {structuredContext.environmentalData.usAqi ?? 'N/A'} (
            {structuredContext.environmentalData.primaryProvenance})
          </Badge>
          <Badge variant="outline">
            Commute: {structuredContext.userPreferences.commuteMode.replace('_', ' ')}
          </Badge>
          <Badge variant="outline">
            Budget: {structuredContext.availableResources.budgetConstraint}
          </Badge>
        </div>
      )}

      {/* Chat Container */}
      <Card className="flex flex-col min-h-[460px] max-h-[640px]">
        <CardHeader className="border-b border-slate-800/70 pb-3">
          <CardTitle className="text-sm text-slate-300 flex items-center gap-2">
            <Bot className="h-4 w-4 text-teal-400" />
            Contextual Dialogue (Non-Diagnostic Public-Health Guidance)
          </CardTitle>
        </CardHeader>

        <CardContent className="flex-1 overflow-y-auto py-4 space-y-4">
          {chatMessages.length === 0 ? (
            <div className="py-8 space-y-5 text-center max-w-xl mx-auto">
              <p className="text-sm text-slate-400">
                Ask about ventilation timing, school commutes, indoor filtration, or activity alternatives. AERIS will reference only verified context data and state uncertainty clearly.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-left">
                {QUICK_PROMPTS.map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => void sendChatMessage(q)}
                    disabled={!structuredContext || sendingChat}
                    className="rounded-xl border border-slate-800 bg-slate-900/70 hover:border-teal-500/40 hover:bg-slate-800/70 px-3.5 py-2.5 text-xs text-slate-200 transition text-left cursor-pointer"
                  >
                    {q}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            chatMessages.map((msg) => (
              <div
                key={msg.id}
                className={`flex gap-3 ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
              >
                {msg.role === 'assistant' && (
                  <div className="h-8 w-8 rounded-xl bg-teal-500/15 border border-teal-500/30 flex items-center justify-center shrink-0 mt-0.5">
                    <Bot className="h-4 w-4 text-teal-300" />
                  </div>
                )}

                <div
                  className={`max-w-[85%] rounded-2xl px-4 py-3 text-sm space-y-2.5 ${
                    msg.role === 'user'
                      ? 'bg-teal-500/20 border border-teal-500/35 text-slate-100'
                      : 'bg-slate-900/85 border border-slate-800 text-slate-200'
                  }`}
                >
                  <p className="leading-relaxed whitespace-pre-wrap">{msg.content}</p>

                  {msg.structured && (
                    <div className="pt-2 border-t border-slate-800/80 space-y-1.5 text-xs">
                      {msg.structured.confidenceOrUncertainty && (
                        <div className="flex items-start gap-1.5 text-amber-300/90">
                          <ShieldAlert className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                          <span>{msg.structured.confidenceOrUncertainty}</span>
                        </div>
                      )}
                      {msg.structured.alternativeAction && (
                        <div className="text-teal-300/90">
                          <span className="font-semibold">Alternative: </span>
                          {msg.structured.alternativeAction}
                        </div>
                      )}
                      {msg.structured.relevantDataReferences &&
                        msg.structured.relevantDataReferences.length > 0 && (
                          <div className="text-slate-400 font-mono text-[11px]">
                            Refs: {msg.structured.relevantDataReferences.join(' | ')}
                          </div>
                        )}
                    </div>
                  )}
                </div>

                {msg.role === 'user' && (
                  <div className="h-8 w-8 rounded-xl bg-slate-800 border border-slate-700 flex items-center justify-center shrink-0 mt-0.5">
                    <User className="h-4 w-4 text-slate-300" />
                  </div>
                )}
              </div>
            ))
          )}

          {sendingChat && (
            <div className="flex items-center gap-2 text-xs text-teal-300 px-2">
              <Sparkles className="h-3.5 w-3.5 animate-pulse" />
              Evaluating context and public-health guidance...
            </div>
          )}
        </CardContent>

        <form
          onSubmit={handleSubmit}
          className="p-4 border-t border-slate-800/80 flex items-center gap-2"
        >
          <Input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask AERIS about today's air quality, commute, or indoor setup..."
            disabled={!structuredContext || sendingChat}
          />
          <Button type="submit" disabled={!structuredContext || sendingChat || !input.trim()}>
            <Send className="h-4 w-4" />
            <span className="hidden sm:inline">Send</span>
          </Button>
        </form>
      </Card>
    </motion.div>
  );
}
