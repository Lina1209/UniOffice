/// <reference types="vite/client" />

declare module "*.css";

declare module "mammoth/mammoth.browser" {
  const mammoth: {
    convertToHtml(input: { arrayBuffer: ArrayBuffer }): Promise<{
      value: string;
      messages: unknown[];
    }>;
  };
  export default mammoth;
}
