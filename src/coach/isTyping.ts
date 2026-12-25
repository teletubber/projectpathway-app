/** True when a key press belongs to a text box, not to the board's shortcuts. */
export const isTyping = (e: KeyboardEvent) => e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement;
