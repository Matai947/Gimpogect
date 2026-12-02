/** A real name: two letters at least, not the «Гость» placeholder the desk cannot tell apart. */
export const realName = (n: string) => n.trim().length >= 2 && !['гость', 'guest', 'қонақ'].includes(n.trim().toLowerCase());
