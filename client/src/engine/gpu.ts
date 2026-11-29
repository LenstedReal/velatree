// WebGL2 yardımcıları: gölgelendirici programları (tanımlı varyantlarla), dokular,
// tamponlar, çerçeve tamponları. Tüm GPU kaynakları tek bir yerden izlenir ki bağlam
// kaybında (webglcontextlost) temizce yeniden kurulabilsin.

export type GL = WebGL2RenderingContext;

export class Program {
  readonly handle: WebGLProgram;
  private locs = new Map<string, WebGLUniformLocation | null>();
  private gl: GL;
  constructor(gl: GL, vs: string, fs: string, defines: string[] = []) {
    this.gl = gl;
    const inject = (src: string) => (defines.length ? src.replace('#version 300 es', `#version 300 es\n${defines.map((d) => `#define ${d}`).join('\n')}`) : src);
    const v = compile(gl, gl.VERTEX_SHADER, inject(vs));
    const f = compile(gl, gl.FRAGMENT_SHADER, inject(fs));
    const p = gl.createProgram();
    if (!p) throw new Error('program oluşturulamadı');
    gl.attachShader(p, v);
    gl.attachShader(p, f);
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(`Gölgelendirici bağlanamadı: ${gl.getProgramInfoLog(p)}`);
    gl.deleteShader(v);
    gl.deleteShader(f);
    this.handle = p;
  }
  use() { this.gl.useProgram(this.handle); return this; }
  loc(name: string) {
    let l = this.locs.get(name);
    if (l === undefined) { l = this.gl.getUniformLocation(this.handle, name); this.locs.set(name, l); }
    return l;
  }
  f1(n: string, v: number) { const l = this.loc(n); if (l) this.gl.uniform1f(l, v); return this; }
  i1(n: string, v: number) { const l = this.loc(n); if (l) this.gl.uniform1i(l, v); return this; }
  f2(n: string, a: number, b: number) { const l = this.loc(n); if (l) this.gl.uniform2f(l, a, b); return this; }
  f3(n: string, v: ArrayLike<number>) { const l = this.loc(n); if (l) this.gl.uniform3f(l, v[0], v[1], v[2]); return this; }
  f4(n: string, v: ArrayLike<number>) { const l = this.loc(n); if (l) this.gl.uniform4f(l, v[0], v[1], v[2], v[3]); return this; }
  f3v(n: string, v: Float32Array) { const l = this.loc(n); if (l) this.gl.uniform3fv(l, v); return this; }
  f4v(n: string, v: Float32Array) { const l = this.loc(n); if (l) this.gl.uniform4fv(l, v); return this; }
  m4(n: string, m: Float32Array) { const l = this.loc(n); if (l) this.gl.uniformMatrix4fv(l, false, m); return this; }
  dispose() { this.gl.deleteProgram(this.handle); }
}

function compile(gl: GL, type: number, src: string) {
  const s = gl.createShader(type);
  if (!s) throw new Error('gölgelendirici oluşturulamadı');
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) {
    const log = gl.getShaderInfoLog(s) ?? '';
    const lines = src.split('\n').map((l, i) => `${String(i + 1).padStart(4)}: ${l}`);
    const m = /ERROR: \d+:(\d+)/.exec(log);
    const at = m ? Number(m[1]) : 0;
    throw new Error(`Gölgelendirici derlenemedi: ${log}\n${lines.slice(Math.max(0, at - 4), at + 2).join('\n')}`);
  }
  return s;
}

export interface Texture { handle: WebGLTexture; width: number; height: number }

export function textureFromImage(gl: GL, image: TexImageSource & { width: number; height: number }, opts: { srgb?: boolean; mipmap?: boolean; repeat?: boolean; aniso?: number } = {}): Texture {
  const t = gl.createTexture();
  if (!t) throw new Error('doku oluşturulamadı');
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  const internal = opts.srgb === false ? gl.RGBA8 : gl.SRGB8_ALPHA8;
  gl.texImage2D(gl.TEXTURE_2D, 0, internal, gl.RGBA, gl.UNSIGNED_BYTE, image);
  const wrap = opts.repeat === false ? gl.CLAMP_TO_EDGE : gl.REPEAT;
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, opts.repeat === false ? gl.CLAMP_TO_EDGE : wrap);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  if (opts.mipmap !== false) {
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    if (opts.aniso) {
      const ext = gl.getExtension('EXT_texture_filter_anisotropic');
      if (ext) gl.texParameterf(gl.TEXTURE_2D, ext.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(opts.aniso, gl.getParameter(ext.MAX_TEXTURE_MAX_ANISOTROPY_EXT)));
    }
  } else gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  return { handle: t, width: image.width, height: image.height };
}

export function solidTexture(gl: GL, rgba: [number, number, number, number]): Texture {
  const t = gl.createTexture()!;
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(rgba));
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  return { handle: t, width: 1, height: 1 };
}

export interface RenderTarget { fbo: WebGLFramebuffer; tex: WebGLTexture | null; rb: WebGLRenderbuffer | null; depth: WebGLRenderbuffer | WebGLTexture | null; width: number; height: number; samples: number }

export function colorTarget(gl: GL, w: number, h: number, format: 'hdr' | 'ldr', withDepth: boolean, samples = 0): RenderTarget {
  const fbo = gl.createFramebuffer()!;
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  const internal = format === 'hdr' ? gl.RGBA16F : gl.RGBA8;
  let tex: WebGLTexture | null = null;
  let rb: WebGLRenderbuffer | null = null;
  if (samples > 0) {
    rb = gl.createRenderbuffer()!;
    gl.bindRenderbuffer(gl.RENDERBUFFER, rb);
    gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, internal, w, h);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, rb);
  } else {
    tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texStorage2D(gl.TEXTURE_2D, 1, internal, w, h);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
  }
  let depth: WebGLRenderbuffer | null = null;
  if (withDepth) {
    depth = gl.createRenderbuffer()!;
    gl.bindRenderbuffer(gl.RENDERBUFFER, depth);
    if (samples > 0) gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, gl.DEPTH_COMPONENT24, w, h);
    else gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, w, h);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depth);
  }
  const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  if (status !== gl.FRAMEBUFFER_COMPLETE) {
    disposeTarget(gl, { fbo, tex, rb, depth, width: w, height: h, samples });
    throw new Error(`çerçeve tamponu eksik (${status.toString(16)})`);
  }
  return { fbo, tex, rb, depth, width: w, height: h, samples };
}

export function depthTarget(gl: GL, size: number): RenderTarget {
  const fbo = gl.createFramebuffer()!;
  const tex = gl.createTexture()!;
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, size, size);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL);
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, tex, 0);
  gl.drawBuffers([gl.NONE]);
  gl.readBuffer(gl.NONE);
  const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  if (status !== gl.FRAMEBUFFER_COMPLETE) throw new Error('gölge tamponu kurulamadı');
  return { fbo, tex, rb: null, depth: tex, width: size, height: size, samples: 0 };
}

export function disposeTarget(gl: GL, t: RenderTarget | null) {
  if (!t) return;
  gl.deleteFramebuffer(t.fbo);
  if (t.tex) gl.deleteTexture(t.tex);
  if (t.rb) gl.deleteRenderbuffer(t.rb);
  if (t.depth && t.depth !== t.tex) {
    if (t.depth instanceof WebGLRenderbuffer) gl.deleteRenderbuffer(t.depth);
    else gl.deleteTexture(t.depth as WebGLTexture);
  }
}

export interface Capabilities { hdr: boolean; msaa: number; maxTexture: number; anisotropy: boolean; renderer: string }

export function capabilities(gl: GL): Capabilities {
  const floatExt = gl.getExtension('EXT_color_buffer_float');
  gl.getExtension('OES_texture_float_linear');
  const dbg = gl.getExtension('WEBGL_debug_renderer_info');
  const renderer = dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL)) : String(gl.getParameter(gl.RENDERER));
  return {
    hdr: Boolean(floatExt),
    msaa: Math.min(4, Number(gl.getParameter(gl.MAX_SAMPLES)) || 0),
    maxTexture: Number(gl.getParameter(gl.MAX_TEXTURE_SIZE)),
    anisotropy: Boolean(gl.getExtension('EXT_texture_filter_anisotropic')),
    renderer,
  };
}
