// The atlas and the tour share one lighting rig. All lighting math is linear.
// Convert to the output colour space only after combining light and material.
export function studioSurface(part, vessels = false) {
  const defines = '#define CG_' + part.toUpperCase() + '\n' + (vessels && part === 'cortex' ? '#define CG_DETAIL\n' : '');
  const shared = defines + `
    varying vec3 cgN, cgV, cgP, cgSky;
    varying float cgVisibility;
    #ifdef CG_CORTEX
      varying vec4 cgState, cgTint;
      varying vec3 cgLight;
    #endif
  `;
  const vertexShader = shared + `
    #ifndef CG_DEEP
      attribute float ao;
      attribute vec3 skyNormal;
    #endif
    #ifdef CG_CORTEX
      attribute float highlight, lesion, medial, curv;
      attribute vec3 hlColor;
      attribute vec4 tint;
    #endif
    void main() {
      vec4 view = modelViewMatrix * vec4(position, 1.);
      cgV = -view.xyz;
      cgP = position;
      cgN = normalize(normalMatrix * normal);
      #ifdef CG_DEEP
        cgVisibility = .94;
        cgSky = cgN;
      #else
        cgVisibility = ao;
        cgSky = normalize(normalMatrix * skyNormal);
      #endif
      #ifdef CG_CORTEX
        cgState = vec4(highlight, lesion, medial, curv);
        cgLight = hlColor;
        cgTint = tint;
      #endif
      gl_Position = projectionMatrix * view;
    }
  `;
  const fragmentShader = shared + `
    uniform float uFocus, uGlass, uFade, uHatch;
    uniform vec3 uLesInk;
    uniform highp sampler3D uGrain;
    #ifdef CG_CORTEX
      uniform float uTintMix, uMedialFade, uCutOpen, uHiPulse;
    #else
      uniform float opacity, uLes, uStrength;
      uniform vec3 diffuse;
      #ifdef CG_DEEP
        uniform vec3 uRest;
      #endif
    #endif

    #ifdef CG_DETAIL
      uniform highp sampler2D uGrid, uPaths;
      uniform vec4 uCell;
      uniform vec3 uCorner;
      ivec2 address(int i) { return ivec2(i & 1023, i >> 10); }

      // Distance to a tapered, surface-following segment, filtered in screen
      // pixels. z carries microrelief under the translucent outer membrane.
      vec3 tracery(vec3 p, float px) {
        ivec3 c = ivec3(floor((p + uCorner) * uCell.w));
        ivec3 d = ivec3(uCell.xyz);
        int index = c.x + d.x * (c.y + d.y * c.z);
        vec2 cell = texelFetch(uGrid, address(index), 0).rg;
        vec3 result = vec3(0.);
        int start = int(cell.x);
        for (int k = 0; k < int(cell.y); k++) {
          vec4 a = texelFetch(uPaths, address(start + k * 2), 0);
          vec4 b = texelFetch(uPaths, address(start + k * 2 + 1), 0);
          vec3 axis = b.xyz - a.xyz;
          float t = clamp(dot(p - a.xyz, axis) / max(dot(axis, axis), 1e-10), 0., 1.);
          float dist = length((p - a.xyz) - axis * t);
          float width = mix(a.w, b.w, t);
          float r = abs(width);
          float soft = max(.00042, .64 * px);
          float coverage = (1. - smoothstep(r - soft, r + soft, dist)) * min(1., r * 2.35 / soft);
          float halo = 1. - smoothstep(.50 * r, 2.18 * r + .65 * soft, dist);
          float mark = .78 * coverage + .22 * halo;
          float bulge = .43 * r * (1. - smoothstep(0., 1.52 * r + soft * .7, dist));
          result = max(result, vec3(width > 0. ? mark : 0., width < 0. ? mark : 0., bulge));
        }
        return result;
      }
    #endif

    // Surface gradient bump mapping, evaluated in view space. One derivative
    // pair covers the pia, capillary relief and fine cerebellar lamellae.
    vec3 relief(vec3 n, float height) {
      vec3 dx = dFdx(-cgV), dy = dFdy(-cgV);
      vec3 p = cross(dy, n), q = cross(n, dx);
      float det = dot(dx, p);
      vec3 slope = (p * dFdx(height) + q * dFdy(height)) / max(abs(det), 1.e-10);
      return normalize(n - sign(det) * slope / (1. + .62 * length(slope)));
    }

    void main() {
      vec3 n = normalize(cgN), v = normalize(cgV);
      float visible = clamp(cgVisibility, .0, 1.);
      vec3 sky = normalize(cgSky);
      float px = max(length(dFdx(cgP)), length(dFdy(cgP)));
      float crease = 1., hit = 0., les = 0., alpha = 1.;
      vec3 accent = vec3(1., .42, .05);

      // Millimetre-scale mottling and smaller membrane roughness. Mip levels
      // preserve fine highlights without shimmer as the camera changes angle.
      vec4 clouds = texture(uGrain, cgP * .142);
      vec4 tissue = texture(uGrain, cgP * .612 + clouds.rgb * .018);
      vec4 fibers = texture(uGrain, cgP * 1.84 + tissue.xyz * .015);
      vec4 fine = texture(uGrain, cgP * 4.84);
      // Match texture bandwidth to projected size. Finer striations resolve
      // as the viewer moves closer and stay fixed to the anatomical surface.
      float closeUp = 1. - smoothstep(.0012, .0045, px);
      vec4 micro = texture(uGrain, cgP * 10.6 + fibers.yxz * .019);
      float textureTone = (clouds.b - .5) * .26 + (tissue.r - .5) * .16
                        + (fibers.g - .5) * .115 + (fine.b - .5) * .17;
      textureTone += closeUp * (.13 * (micro.g - .5) + .11 * (fine.r - .5));
      float bump = .00162 * (tissue.b - .5) + .00072 * (fibers.r - .5)
                 + .00042 * (fine.g - .5) + .00016 * closeUp * (micro.b - .5);
      vec3 blood = vec3(0.);
      #ifdef CG_DETAIL
        blood = tracery(cgP, px);
        bump += blood.z;
      #endif
      vec3 reflectance = mix(vec3(.54, .225, .155), vec3(.96, .663, .516), .30 + .55 * clouds.g + .20 * tissue.r);
      reflectance *= 1. + textureTone;
      reflectance = mix(reflectance, vec3(.23, .026, .015), .83 * blood.x);
      reflectance = mix(reflectance, vec3(.137, .057, .065), .76 * blood.y);

      #ifdef CG_CORTEX
        hit = clamp(cgState.x, 0., 1.);
        les = cgState.y;
        float seam = cgState.z * (1. - uCutOpen);
        accent = cgLight / max(.001, hit);
        hit *= 1. - .90 * seam * (1. - uGlass);
        // Honour explicit teaching tints, overlays, lesions and the medial cut.
        float tintAmount = uTintMix * (1. - uFocus) * (1. - seam) * step(.001, length(cgTint.rgb));
        reflectance = mix(reflectance, cgTint.rgb, tintAmount);
        crease = .64 + .43 * smoothstep(.04, .64, cgState.w);
        float reveal = max(cgState.z * uCutOpen, hit * .82);
        visible = mix(visible, max(visible, .74), reveal);
        sky = normalize(mix(sky, n, reveal));
      #else
        hit = uStrength;
        les = uLes;
        accent = diffuse;
        alpha = opacity;
        #ifdef CG_DEEP
          reflectance = uRest * (1. + textureTone);
        #endif
        #ifdef CG_STEM
          reflectance *= vec3(.94, .97, 1.);
        #endif
        #ifdef CG_CEREBELLUM
          float r = length(vec2(cgP.x * .80, cgP.z + .29));
          float dy = cgP.y + .76;
          float phase = dy * 298. + 16. * r + 6. * sin(9. * r + cgP.y * 6.)
                      + 2. * sin(cgP.x * 18. + cgP.z * 8.) + .79 * sin(cgP.x * 34. - cgP.z * 21.)
                      + 2. * sin(cgP.z * 43. + cgP.y * 38.) + 1.3 * sin(dy * 83.) + clouds.g * 2.8;
          float band = .5 + .5 * cos(phase);
          float filtered = 1. - smoothstep(1.5, 4.6, fwidth(phase));
          crease = 1. - .38 * pow(band, 4.) * filtered;
          bump -= .0018 * band * filtered;
          reflectance *= vec3(.89, .775, .765);
        #endif
      #endif

      n = relief(n, bump);
      float facing = clamp(dot(n, v), 0., 1.);
      float fresnel = pow(1. - facing, 3.);
      vec3 key = normalize(vec3(-.68, .97, .43));
      vec3 rim = normalize(vec3(.92, .56, -.74));
      vec3 side = normalize(vec3(-1., -.12, -.68));
      float ndl = dot(n, key);
      float direct = clamp((ndl + .16) / 1.16, 0., 1.);
      float edge = max(dot(n, rim), 0.);
      float keySky = clamp(visible * 1.46 + 1.7 * (dot(sky, key) - ndl), .02, 1.);
      float rimSky = clamp(visible * 1.48 + 1.26 * (dot(sky, rim) - edge), 0., 1.);
      float facingSky = .57 + .43 * smoothstep(-.4, .8, sky.y);
      float fill = max(dot(n, normalize(vec3(.34, -.86, .38))), 0.);
      float occlusion = .062 + .938 * pow(visible, 1.76);
      vec3 light = vec3(.06, .073, .108) * facingSky + vec3(1.21, 1.15, 1.08) * direct * keySky
                 + vec3(.46, .69, 1.26) * edge * rimSky + vec3(.116, .068, .043) * fill
                 + vec3(.56, .23, .14) * max(dot(side, n), 0.) * visible;
      float specular = max(dot(normalize(key + v), n), 0.);
      float rimSpec = max(dot(normalize(rim + v), n), 0.);
      float sheen = .097 * pow(specular, 18.) + (.27 + .21 * (fine.r - .5)) * pow(specular, 122.);
      vec3 spec = vec3(1., .98, .95) * sheen * keySky;
      spec += vec3(.52, .75, 1.) * (pow(rimSpec, 29.) * .23 + .46 * pow(rimSpec, 132.)) * rimSky;
      spec += vec3(.26, .32, .44) * fresnel * (.16 + edge) * visible;
      float focus = uFocus * (1. - hit);
      reflectance = mix(reflectance, accent * 1.14, hit);
      vec3 colour = (light * reflectance * crease + spec) * occlusion * (1. - .38 * focus);
      // Warm bounce just inside a fold, blue grazing light on the far rim.
      colour += vec3(.014, .0045, .003) * (1. - visible);
      colour += vec3(.042, .098, .17) * fresnel * edge * rimSky * occlusion;
      colour += accent * hit * (.102 + .08 * fresnel);
      #ifdef CG_CORTEX
        colour *= 1. + uHiPulse * hit;
      #endif
      // A soft shoulder preserves texture in the brightest highlights.
      colour = min(colour, .73) + .27 * (1. - exp(-max(colour - .73, vec3(0.)) / .27));
      if (les > 0.) {
        float stripe = smoothstep(.48, .62, fract((gl_FragCoord.x + gl_FragCoord.y) / max(1., uHatch)));
        colour = mix(colour, mix(vec3(.38) * light * occlusion, uLesInk, stripe * .86), les);
      }
      #ifdef CG_CORTEX
        float open = uGlass * (1. - max(hit, les));
        // Keep the silhouette and sulci as landmarks through the shell. A
        // thin, dark face leaves the small inner structures in clear view.
        float outline = pow(1. - facing, 2.85);
        vec3 shell = mix(vec3(.07, .095, .15), vec3(.72, .85, 1.), outline) * (.52 + .48 * visible);
        float a = (.026 + .57 * outline + .065 * visible) * (1. - uMedialFade * cgState.z);
        alpha = mix(1., a, open) * uFade;
        colour = mix(colour, shell, open);
      #endif
      #ifdef CG_CEREBELLUM
        colour = mix(colour, vec3(.095, .116, .15) * (.58 + .42 * direct), uGlass * focus * (1. - les));
      #endif
      gl_FragColor = vec4(colour, alpha);
      #include <colorspace_fragment>
    }
  `;
  return { vertexShader, fragmentShader };
}
