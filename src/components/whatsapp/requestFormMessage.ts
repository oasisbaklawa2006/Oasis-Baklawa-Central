/** Puts the new-customer request form link in the reply draft. Staff still press Send. */
export function withRequestFormMessage(draft: string, origin: string): string {
  const url = `${origin}/buyer/access-request`;
  if (draft.includes(url)) return draft;
  const message = `Please fill in this short form so we can set up your account and share our B2B catalogue: ${url}`;
  return draft.trim() ? `${draft.trim()} ${message}` : message;
}
