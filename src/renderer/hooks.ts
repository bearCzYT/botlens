/** Late-bound functions that pages set so other modules (e.g. message rendering) can call them. */
export const hooks = {
  goChannel: (_id: string) => {},
  insertIntoComposer: (_text: string) => {},
};
