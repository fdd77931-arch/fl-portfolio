(() => {
  const canvas = document.querySelector('.cat-motion');
  const image = canvas.previousElementSibling;
  const control = document.querySelector('.cat-motion-control');
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  let render;
  let inView = false;
  let paused = false;
  let frame = 0;
  let elapsed = 0;
  let lastPaint;

  // These coordinates match the original illustration at 864 × 576.
  const fragmentSource = `
    precision mediump float;
    varying vec2 uv;
    uniform sampler2D portrait;
    uniform vec3 motion;
    const vec2 art = vec2(864.0, 576.0);

    float region(vec2 position, vec2 center, vec2 radius) {
      return 1.0 - smoothstep(0.0, 1.0, length((position - center) / radius));
    }

    vec2 eyelid(vec2 position, vec2 eye, vec2 size, float tilt) {
      float x = (position.x - eye.x) / size.x;
      float edge = 1.0 - smoothstep(0.58, 1.0, abs(x));
      float curve = sqrt(max(0.0, 1.0 - x * x));
      float center = eye.y + tilt * x;
      float upper = center - size.y * curve;
      float lower = center + size.y * 0.8 * curve;
      float start = upper - 22.0;
      float closed = mix(upper, lower - 1.3, motion.y * edge);
      if (position.y >= start && position.y < lower && edge > 0.0) {
        if (position.y < closed) {
          position.y = mix(start, upper, (position.y - start) / max(1.0, closed - start));
        } else {
          position.y = mix(upper, lower, (position.y - closed) / max(1.0, lower - closed));
        }
      }
      return position;
    }

    void main() {
      vec2 position = uv * art;
      float breath = region(position, vec2(454.0, 287.0), vec2(171.0, 168.0));
      position += vec2(0.95, 2.75) * motion.x * breath;
      float ear = region(position, vec2(341.0, 174.0), vec2(47.0, 43.0));
      position += vec2(4.9, -2.0) * motion.z * ear;
      position = eyelid(position, vec2(446.0, 278.0), vec2(24.0, 20.5), -2.0);
      position = eyelid(position, vec2(518.0, 259.0), vec2(19.0, 20.5), -2.5);
      gl_FragColor = texture2D(portrait, position / art);
    }
  `;

  function createRenderer() {
    const gl = canvas.getContext('webgl', { alpha: false, antialias: false });
    if (!gl) return null;

    const program = gl.createProgram();
    const compile = (type, source) => {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      return gl.getShaderParameter(shader, gl.COMPILE_STATUS) ? shader : null;
    };
    const vertex = compile(gl.VERTEX_SHADER, `
      attribute vec2 point;
      varying vec2 uv;
      void main() {
        uv = vec2(point.x + 1.0, 1.0 - point.y) * 0.5;
        gl_Position = vec4(point, 0.0, 1.0);
      }
    `);
    const fragment = compile(gl.FRAGMENT_SHADER, fragmentSource);
    if (!vertex || !fragment) return null;
    gl.attachShader(program, vertex);
    gl.attachShader(program, fragment);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
    gl.useProgram(program);
    gl.deleteShader(vertex);
    gl.deleteShader(fragment);

    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const point = gl.getAttribLocation(program, 'point');
    gl.enableVertexAttribArray(point);
    gl.vertexAttribPointer(point, 2, gl.FLOAT, false, 0, 0);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, image);
    const motion = gl.getUniformLocation(program, 'motion');

    return (seconds) => {
      const width = Math.min(1440, Math.max(1, Math.round(image.clientWidth * Math.min(devicePixelRatio, 2))));
      if (canvas.width !== width || canvas.height !== Math.round(width * 2 / 3)) {
        canvas.width = width;
        canvas.height = Math.round(width * 2 / 3);
        gl.viewport(0, 0, canvas.width, canvas.height);
      }
      const loopTime = seconds % 13.8;
      const blink = Math.max(pulse(loopTime, 1.65, 0.18), pulse(loopTime, 5.85, 0.18),
        pulse(loopTime, 6.21, 0.15), pulse(loopTime, 10.64, 0.20));
      const ear = Math.max(pulse(loopTime, 3.03, 0.24), pulse(loopTime, 9.02, 0.24));
      gl.uniform3f(motion, (1 - Math.cos(seconds * Math.PI / 2.3)) / 2, blink, ear);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    };
  }

  function pulse(time, center, halfWidth) {
    const distance = Math.min(1, Math.abs(time - center) / halfWidth);
    return (1 + Math.cos(distance * Math.PI)) / 2;
  }

  function tick(now) {
    frame = requestAnimationFrame(tick);
    if (lastPaint !== undefined && now - lastPaint < 30) return;
    if (lastPaint !== undefined) elapsed += Math.min(80, now - lastPaint) / 1000;
    lastPaint = now;
    render(elapsed);
  }

  function update() {
    if (reducedMotion.matches || !image.naturalWidth) {
      control.hidden = true;
    } else {
      if (!render && inView) {
        try { render = createRenderer(); } catch { render = null; }
      }
      control.hidden = !render;
    }
    const active = !control.hidden && inView && !paused && !document.hidden;
    if (active && !frame) {
      render(elapsed);
      frame = requestAnimationFrame(tick);
    } else if (!active && frame) {
      cancelAnimationFrame(frame);
      frame = 0;
      lastPaint = undefined;
    }
    canvas.hidden = !active;
  }

  control.addEventListener('click', () => {
    paused = !paused;
    const label = paused ? '播放小猫动画' : '暂停小猫动画';
    control.classList.toggle('is-paused', paused);
    control.setAttribute('aria-label', label);
    control.title = label;
    update();
  });
  canvas.addEventListener('webglcontextlost', (event) => {
    event.preventDefault();
    render = null;
    update();
  });
  canvas.addEventListener('webglcontextrestored', update);
  image.addEventListener('load', update);
  reducedMotion.addEventListener('change', update);
  document.addEventListener('visibilitychange', update);

  const visibleThreshold = 0.05;
  new IntersectionObserver(([entry]) => {
    inView = entry.intersectionRatio >= visibleThreshold;
    update();
  }, { threshold: visibleThreshold }).observe(image);
})();
