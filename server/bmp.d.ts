declare module 'bmp-js' {
  export default { decode(bytes: Buffer): { width: number; height: number; data: Buffer } };
}
