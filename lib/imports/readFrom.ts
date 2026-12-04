/**
 * How the chat widget names the text it got from a photo or PDF, so the
 * import knows to ask for a closer look. Shared by the browser and the server.
 */
export const READ_FROM = /\(read from (photo|PDF)\)\.csv$/i;

export const readFromName = (fileName: string, kind: "photo" | "PDF") => `${fileName} (read from ${kind}).csv`;
