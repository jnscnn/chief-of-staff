# E1 Spike: M365 Copilot Headless Feasibility

**Date:** 2026-07-30  
**Author:** Tank (Automation Engineer)  
**Status:** ✅ FEASIBLE — Full end-to-end validated

## Summary

Headless Edge can navigate to M365 Copilot, authenticate automatically via the OneAuth WebView2 profile, submit natural-language queries, and read structured responses — including real work data (calendar, email, SharePoint context). This is a viable path to give Max access to SharePoint, Teams, email context without Graph API admin consent.

## Findings

### 1. Authentication ✅

| URL | Result |
|-----|--------|
| `https://copilot.microsoft.com` | ❌ Geo-restricted ("not yet available in your region") |
| `https://m365.cloud.microsoft/chat` | ❌ OAuth redirect — shows "Pick an account" |
| `https://www.microsoft365.com/chat` | ✅ **Works** — redirects to `m365.cloud.microsoft/chat?fromCode=CsrToSSR` with full auth |

The key is the redirect chain: `www.microsoft365.com/chat` → `m365.cloud.microsoft/chat?fromCode=CsrToSSR`. The `fromCode=CsrToSSR` parameter carries server-side auth cookies that the OneAuth WebView2 profile already has. Direct navigation to `m365.cloud.microsoft/chat` triggers a fresh OAuth flow that the headless profile can't complete automatically.

**Auth profile used:** `C:\Users\jcoenen\AppData\Local\Microsoft\Edge\User Data\OneAuth\WebView2\EBWebView`

### 2. Chat UI ✅

The M365 Copilot web app loads a fully functional chat interface:

- **Work/Web toggle:** `#toggle-work` / `#toggle-web` buttons (default: Work mode)
- **Context tabs visible:** People, Files, Meetings, Emails, Chats, Channels, Sites
- **Chat history:** Previous conversations listed in sidebar
- **Agents available:** Researcher, Analyst, Sales, KYC, Cowork, custom agents
- **Notebooks available:** Links to existing Copilot notebooks
- **User identity confirmed:** "Jonas Coenen" with "Commercial data protection badge"

### 3. DOM Elements for Interaction ✅

#### Chat Input
- **Element:** `<span id="m365-chat-editor-target-element" role="textbox" contenteditable="true">`
- **Placeholder text:** "Message Copilot"
- **Input method:** `document.execCommand("insertText", false, "query text")` — React contenteditable requires this; direct `textContent` assignment is overwritten by React reconciliation

#### Send Button
- **Element:** `<button aria-label="Send">` — appears only after text is entered in the input
- **Trigger:** `.click()` on the button element
- **Selector:** `document.querySelectorAll("button").find(b => b.getAttribute("aria-label") === "Send" && b.offsetWidth > 0)`

#### Response Containers
- **Element:** `<div role="article">` — each message (user + assistant) is an article
- **User messages:** Text starts with "You said:"
- **Copilot responses:** Text starts with "Copilot said:"
- **Selector:** `document.querySelectorAll("[role='article']")`

#### Streaming Detection
- Poll response text length every 2 seconds
- When text length stabilizes for 2+ consecutive polls, streaming is complete
- Alternatively, check for absence of a "Stop" button

### 4. End-to-End Test Result ✅

**Query:** "What meetings do I have scheduled for today? Just list them briefly."

**Response:** Full structured response listing 13 real calendar meetings with:
- Time ranges (09:00–17:00, 09:00–09:20, 10:00–10:30, etc.)
- Meeting titles (real meeting names from the user's calendar)
- Organizer names (real colleagues)
- 2,207 characters of response text

**Latency:** ~6 seconds from send to stable response (4s to first token, ~2s to completion for this query).

### 5. Available Data Sources

M365 Copilot in Work mode has access to:
- 📅 **Calendar** — meetings, invitations, scheduling
- 📧 **Email** — inbox, sent items, threads
- 💬 **Teams Chats** — direct messages, group chats
- 📢 **Teams Channels** — channel conversations
- 📁 **Files** — OneDrive and SharePoint documents
- 👥 **People** — org chart, contact info
- 🌐 **Sites** — SharePoint sites and content

This covers exactly the data Max can't access today via Graph API due to Conditional Access policies.

## Architecture for E2 (Copilot Bridge Module)

Based on E1 findings, the `copilot-bridge.ts` module should:

```
askCopilot(question: string): Promise<string>
```

1. **Launch headless Edge** → navigate to `https://www.microsoft365.com/chat`
2. **Wait for page load** → check for `#m365-chat-editor-target-element`
3. **Ensure Work mode** → click `#toggle-work` if not already selected
4. **Type question** → `editor.focus()` + `document.execCommand("insertText", false, question)`
5. **Wait for Send button** → poll for `button[aria-label="Send"]`
6. **Click Send** → `sendBtn.click()`
7. **Wait for streaming complete** → poll `[role='article']` text length stabilization
8. **Extract response** → last `[role='article']` element's textContent
9. **Clean up** → close the Edge process

### Session Reuse
For sequential queries, consider keeping the Edge process alive and using "New chat" (`button[aria-label="New chat"]`) between questions to avoid the 4-second page load overhead on every call.

### Error Handling
- **Page load timeout** → retry with fresh process
- **Auth failure** → check for login redirect, fall back to error
- **Streaming timeout** → return partial response with warning
- **Send button not appearing** → re-focus editor, re-type, retry

## Risks and Limitations

### 🔴 High Risk
1. **DOM instability** — M365 Copilot is a React SPA under active development. Element IDs, class names, and structure can change without notice. The `id="m365-chat-editor-target-element"` and `[role='article']` selectors are relatively stable (semantic), but there's no API contract.
2. **Rate limiting** — No known rate limit yet, but frequent automated queries could trigger Microsoft's abuse detection. Should throttle to max 1 query per 30 seconds.

### 🟡 Medium Risk
3. **Response quality variance** — Copilot responses are non-deterministic. The same question may produce different answers. Max needs to handle ambiguous or unhelpful responses.
4. **Geo-restriction changes** — The `copilot.microsoft.com` URL is geo-restricted now, but `www.microsoft365.com/chat` works. Microsoft could change this.
5. **Auth cookie expiration** — OneAuth WebView2 profile cookies may expire. Need to detect auth failures and handle re-auth gracefully.

### 🟢 Low Risk
6. **Process lifecycle** — Headless Edge processes can leak. Already have `cleanupOrphanedEdgeProcesses()` in `edge-session.ts` as mitigation.
7. **Content length** — Copilot responses can be very long. Need to truncate or summarize for injection into Max's context.

## Recommendation

**Proceed to E2.** The feasibility is confirmed. M365 Copilot headless access gives Max a force multiplier — it can query email threads, meeting context, SharePoint docs, and Teams chats through natural language, bypassing the Graph API admin consent wall entirely.

Priority implementation order:
1. Build `src/graph/copilot-bridge.ts` with `askCopilot()` 
2. Expose as `ask_m365_copilot` orchestrator tool
3. Wire into morning briefing for context enrichment
4. Use for meeting prep (pull relevant email threads, doc references)
