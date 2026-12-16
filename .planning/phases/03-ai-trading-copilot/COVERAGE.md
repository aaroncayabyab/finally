# API Coverage — LiteLLM → OpenAI (gpt-6-luna)

> Full coverage by default. Opt-outs are explicit, reasoned decisions.
> Integration: plan 03-06 (`backend/app/llm/litellm_client.py`), behind the LLM client seam from plan 03-01. Contract: PLAN.md §9, CHAT-02.

| capability | decision | reason |
|---|---|---|
| chat completion with strict structured output (json_schema, async acompletion) | INTEGRATE | The one call chat needs: PLAN.md §9 and CHAT-02 (gpt-6-luna, reasoning_effort low, 30 s timeout) |
| reasoning effort control | INTEGRATE | reasoning_effort="low" set explicitly, as PLAN.md §9 requires |
| request timeout | INTEGRATE | timeout=30 per call plus an outer 35 s ceiling (CHAT-02, CHAT-06) |
| error and exception mapping | INTEGRATE | litellm.Timeout and TimeoutError map to 504; every other LiteLLM or OpenAI error maps to 502 (CHAT-06) |
| refusal and finish_reason handling | INTEGRATE | A refusal or a finish_reason other than stop is malformed output, so 502 with nothing executed (CHAT-06) |
| streaming responses | OPT-OUT | PLAN.md §9: the complete JSON reply is returned; no token-by-token streaming, a loading indicator is enough |
| tool / function calling | OPT-OUT | PLAN.md §9 uses structured outputs for actions instead of tools |
| retries, fallbacks and router | OPT-OUT | CHAT-02 requires no retries (num_retries=0); one model, no fallback |
| embeddings | OPT-OUT | not needed: no retrieval or semantic search in FinAlly |
| image generation and vision input | OPT-OUT | not needed: chat is text only |
| audio (speech and transcription) | OPT-OUT | not needed: chat is text only |
| moderation endpoint | OPT-OUT | not needed: single local user, fake money, all actions validated by the same rules as manual trades |
| batch API | OPT-OUT | not needed: one interactive request at a time (CHAT-09) |
| fine-tuning | OPT-OUT | explicitly out of scope: PLAN.md fixes the gpt-6-luna model |
| Responses API | OPT-OUT | not needed: Chat Completions with strict json_schema covers the contract |
| callbacks, logging and telemetry integrations | OPT-OUT | privacy: prompts, messages and the API key are never logged or sent to third parties |
| LiteLLM proxy server | OPT-OUT | not used: the SDK is called in-process from the single FastAPI worker |
| response caching | OPT-OUT | not needed: every turn has fresh portfolio context, so cached replies would be wrong |
| cost tracking and budgets | OPT-OUT | not needed for v1: the local cost map is bundled only to avoid a remote fetch at import |
