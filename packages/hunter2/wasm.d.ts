declare module "*.wasm" {
  const module: WebAssembly.Module;
  export default module;
}

// The subset of WebAssembly hunter2 uses. @types/node doesn't declare it and lib.dom is too broad;
// in a Worker build, @cloudflare/workers-types provides the full namespace instead.
declare namespace WebAssembly {
  class Module {
    constructor(bytes: Uint8Array);
  }

  class Memory {
    readonly buffer: ArrayBuffer;
  }

  class Instance {
    constructor(module: Module);
    readonly exports: { readonly [name: string]: Memory | Function };
  }
}
