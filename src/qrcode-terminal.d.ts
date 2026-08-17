declare module "qrcode-terminal" {
  interface QrCodeTerminal {
    generate(
      input: string,
      options: { small?: boolean },
      callback?: (output: string) => void,
    ): void;
  }

  const qrcodeTerminal: QrCodeTerminal;
  export default qrcodeTerminal;
}
