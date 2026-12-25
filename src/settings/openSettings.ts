// Lets any screen open the Settings tab.
let handler: () => void = () => {};
export const onOpenSettings = (go: () => void) => {
  handler = go;
};
export const openSettings = () => handler();
