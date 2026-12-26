export type GL = WebGL2RenderingContext;

export interface Target { fbo: WebGLFramebuffer; tex: WebGLTexture; width: number; height: number }

/** Lets the browser compile on its own threads, where it can. */
const COMPLETION_STATUS = 0x91b1;

export class Program {
  readonly handle: WebGLProgram;
  private readonly shaders: WebGLShader[];
  private readonly locations = new Map<string, WebGLUniformLocation | null>();
  private checked = false;

  /** Starts compiling and returns at once. Call `ready` before the first use to avoid blocking the page. */
  constructor(private readonly gl: GL, vertex: string, fragment: string) {
    const compile = (type: number, source: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, source);
      gl.compileShader(s);
      return s;
    };
    this.shaders = [compile(gl.VERTEX_SHADER, vertex), compile(gl.FRAGMENT_SHADER, fragment)];
    this.handle = gl.createProgram()!;
    this.shaders.forEach((s) => gl.attachShader(this.handle, s));
    gl.linkProgram(this.handle);
  }

  /** True once compiling has finished. Browsers without the extension can't say, so they answer yes and wait on first use. */
  get ready(): boolean {
    return this.checked || !this.gl.getExtension('KHR_parallel_shader_compile') || !!this.gl.getProgramParameter(this.handle, COMPLETION_STATUS);
  }

  /** Asks the driver about the program. The answer waits for everything queued before it, so ask while the GPU is idle. */
  check() {
    if (this.checked) return;
    const { gl } = this;
    this.checked = true;
    if (!gl.getProgramParameter(this.handle, gl.LINK_STATUS) && !gl.isContextLost()) {
      throw new Error([...this.shaders.map((s) => gl.getShaderInfoLog(s)), gl.getProgramInfoLog(this.handle)].filter(Boolean).join('\n'));
    }
    this.shaders.forEach((s) => gl.deleteShader(s));
  }

  private loc(name: string) {
    if (!this.locations.has(name)) this.locations.set(name, this.gl.getUniformLocation(this.handle, name));
    return this.locations.get(name)!;
  }

  use() { this.check(); this.gl.useProgram(this.handle); return this; }
  boxes(name: string, v: readonly (readonly number[])[]) { if (v.length) this.gl.uniform4fv(this.loc(name), v.flat()); return this; }
  i(name: string, v: number) { this.gl.uniform1i(this.loc(name), v); return this; }
  f(name: string, ...v: number[]) {
    const { gl } = this, l = this.loc(name);
    if (l === null) return this;
    if (v.length === 1) gl.uniform1f(l, v[0]);
    else if (v.length === 2) gl.uniform2f(l, v[0], v[1]);
    else gl.uniform3f(l, v[0], v[1], v[2]);
    return this;
  }
  v4(name: string, x: number, y: number, z: number, w: number) { this.gl.uniform4f(this.loc(name), x, y, z, w); return this; }
  tex(name: string, unit: number, texture: WebGLTexture) {
    const { gl } = this;
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.uniform1i(this.loc(name), unit);
    return this;
  }
  dispose() {
    if (!this.checked) this.shaders.forEach((s) => this.gl.deleteShader(s));
    this.gl.deleteProgram(this.handle);
  }
}

/** Asks the GPU how long its own work takes, one frame at a time, without ever waiting for the answer. */
export class GpuClock {
  private readonly ext: { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number } | null;
  private query: WebGLQuery | null = null;
  private running = false;
  constructor(private readonly gl: GL) { this.ext = gl.getExtension('EXT_disjoint_timer_query_webgl2'); }

  begin() {
    if (!this.ext || this.query) return;
    this.query = this.gl.createQuery();
    if (!this.query) return;
    this.gl.beginQuery(this.ext.TIME_ELAPSED_EXT, this.query);
    this.running = true;
  }
  end() { if (this.ext && this.running) { this.gl.endQuery(this.ext.TIME_ELAPSED_EXT); this.running = false; } }

  /** Milliseconds of a recent frame, once; null while there is nothing new. */
  read(): number | null {
    const { gl, ext, query } = this;
    if (!ext || !query || this.running || !gl.getQueryParameter(query, gl.QUERY_RESULT_AVAILABLE)) return null;
    // Disjoint: the GPU changed speed or was taken away meanwhile, so the number means nothing.
    const ms = gl.getParameter(ext.GPU_DISJOINT_EXT) ? null : (gl.getQueryParameter(query, gl.QUERY_RESULT) as number) / 1e6;
    gl.deleteQuery(query);
    this.query = null;
    return ms;
  }
  dispose() { this.end(); if (this.query) this.gl.deleteQuery(this.query); this.query = null; }
}

/** Half-float colour target: enough range for highlights, and filterable everywhere WebGL2 can render to it. */
export function createTarget(gl: GL, width: number, height: number): Target {
  const tex = gl.createTexture()!;
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA16F, width, height);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  const fbo = gl.createFramebuffer()!;
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
  gl.clearColor(0, 0, 0, 1);
  gl.clear(gl.COLOR_BUFFER_BIT);
  return { fbo, tex, width, height };
}

/** Draws a shader once into textures and keeps only the textures. `inputs` arrive as uLayer0, uLayer1, … */
export function bake(gl: GL, program: Program, width: number, height: number, outputs: number, wrapX: number, inputs: readonly WebGLTexture[] = []): WebGLTexture[] {
  const fbo = gl.createFramebuffer()!;
  const textures = Array.from({ length: outputs }, (_, i) => {
    const t = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texStorage2D(gl.TEXTURE_2D, Math.floor(Math.log2(Math.max(width, height))) + 1, gl.RGBA16F, width, height);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrapX);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, t, 0);
    return t;
  });
  gl.drawBuffers(textures.map((_, i) => gl.COLOR_ATTACHMENT0 + i));
  gl.viewport(0, 0, width, height);
  gl.disable(gl.BLEND);
  program.use();
  inputs.forEach((t, i) => program.tex(`uLayer${i}`, i, t)); // after the outputs exist: creating them borrows a texture unit
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  gl.deleteFramebuffer(fbo);
  textures.forEach((t) => { gl.bindTexture(gl.TEXTURE_2D, t); gl.generateMipmap(gl.TEXTURE_2D); });
  return textures;
}

export function disposeTarget(gl: GL, t: Target) { gl.deleteFramebuffer(t.fbo); gl.deleteTexture(t.tex); }

/** Draws the attribute-less full-screen triangle into `target`, or the canvas when null. */
export function draw(gl: GL, target: Target | null) {
  gl.bindFramebuffer(gl.FRAMEBUFFER, target ? target.fbo : null);
  gl.viewport(0, 0, target ? target.width : gl.drawingBufferWidth, target ? target.height : gl.drawingBufferHeight);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
}
