declare module '@sherpaw/asr-factory' {
  import type { WebAssemblyModule, WebAssemblyModuleFactory } from '@sherpaw/shared';
  const factory: WebAssemblyModuleFactory;
  export default factory;
}
