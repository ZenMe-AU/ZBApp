// Only known public service messages may cross into findings; never forward provider payloads.
const reasons: Record<string, Record<string, string>> = {
  Matcher: {
    'A search condition was not grounded in the definition. Refine the definition and retry.': 'A search condition was not grounded in the definition. Refine the definition and retry.',
    'The AI search plan omitted a required condition. Refine the definition and retry.': 'The AI search plan omitted a required condition. Refine the definition and retry.',
    'Semantic search is unavailable. Check QFF Repository and the embedding provider settings, then retry.': 'Semantic search is unavailable. Check QFF Repository and the embedding provider settings, then retry.',
    'The matching assessment could not be verified.': 'The AI assessment failed validation of its format or source citations. Retry the search.',
    'The AI assessment omitted, duplicated or conflicted on a condition.': 'The AI response has missing, duplicate or conflicting condition results. Retry the search.',
    'The AI assessment returned malformed evidence.': 'The AI response contains incorrectly formatted evidence. Retry the search.',
    'The AI assessment cited a source outside this identity.': 'The AI cited a source that does not belong to this identity. No assessment was accepted.',
    'The AI assessment quote did not exactly match the saved source.': 'The AI quotation differs from the saved source text. No assessment was accepted.',
    'The AI assessment made a known judgment without evidence.': 'The AI claimed a confirmed result without supporting evidence. No assessment was accepted.',
    'The matching evidence review did not approve this assessment.': 'The evidence review did not approve the AI assessment. No matching decision was accepted. Retry or clarify the criteria.',
    "This fixture could not be read. It has not been classified as a non-match.": 'Identity Repository could not supply a readable profile for this identity. Check its saved data and retry.',
    'The Matcher took too long to respond. Please retry.': 'The AI response timed out. Retry the search.',
    'The Matcher could not read the AI response. Please retry.': 'The AI returned an unreadable or incomplete response, or the connection failed. Retry the search.',
    'The Matcher AI connection returned an error. Please retry.': 'The AI provider rejected the request. Retry or check the Matcher provider settings.',
    'The Matcher AI provider rate or quota limit was reached. Wait or check your quota before retrying.': 'The AI provider rate or quota limit was reached (429). Wait or check the quota before retrying.',
    'The Matcher AI provider rejected access. Check the API key and model permissions.': 'The AI provider rejected access (401/403). Check the API key and model permissions.',
    'The Matcher AI provider is temporarily unavailable. Please retry later.': 'The AI provider returned a server error. Retry later.',
    'This matching context is too large. No source information was silently dropped.': 'This identity’s matching context exceeds the request size limit. Reduce the source fixture before retrying.',
    'The Matcher received invalid JSON.': 'The AI response was not valid JSON. Retry the search.',
    'The Matcher request or response is too large. Start a new exploration or use a smaller source fixture.': 'The matching request or response exceeded its size limit.',
  },
  IDT: {
    'The digital twin could not verify this research finding. Please retry or clarify the criteria.': 'The twin’s response failed validation or evidence review. No unverified answer was accepted. Retry or clarify the question.',
    'The digital twin took too long to respond. Please retry.': 'The twin’s AI response timed out. Retry the question.',
    'The digital twin could not read the AI response. Please retry.': 'The twin’s AI returned an unreadable or incomplete response, or the connection failed. Retry the question.',
    'The digital twin AI connection returned an error. Please retry.': 'The twin’s AI provider rejected the request. Retry or check the IDT provider settings.',
    'This twin context is too large. No source information was silently dropped.': 'This identity’s twin context exceeds the request size limit.',
    "The digital twin AI connection is disabled. Configure IDT's local settings to explore responses.": 'The twin’s AI connection is disabled. Enable it in the IDT local settings.',
  },
};
export function failureReason(service: 'Matcher' | 'IDT', message: unknown): string | undefined {
  return typeof message === 'string' && Object.hasOwn(reasons[service], message) ? reasons[service][message] : undefined;
}
