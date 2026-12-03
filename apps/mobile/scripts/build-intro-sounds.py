# Builds the intro slides' UI sounds (synthesised, no samples, no credits).
# Run: python3 scripts/build-intro-sounds.py assets/sounds
# Each sound is short, soft and tuned to one C-major pentatonic so overlapping cues never clash.
import math, random, struct, sys, wave

SR = 44100
OUT = sys.argv[1] if len(sys.argv) > 1 else 'assets/sounds'
random.seed(7)


def write(name, s, db):
    m = max(abs(x) for x in s) or 1
    g = 10 ** (db / 20) / m
    w = wave.open(f'{OUT}/{name}.wav', 'wb')
    w.setnchannels(1)
    w.setsampwidth(2)
    w.setframerate(SR)
    w.writeframes(struct.pack('<%dh' % len(s), *[int(round(max(-1, min(1, x * g)) * 32767)) for x in s]))
    w.close()


def n(sec):
    return int(sec * SR)


def edges(s, a=0.001, r=0.006):
    """Click-free start and end."""
    A, R, L = n(a), n(r), len(s)
    return [x * min(1, (i + 1) / max(1, A), (L - i) / max(1, R)) for i, x in enumerate(s)]


def mix(*parts):
    """parts: (offset_sec, samples, gain)"""
    L = max(n(o) + len(s) for o, s, _ in parts)
    out = [0.0] * L
    for o, s, g in parts:
        b = n(o)
        for i, x in enumerate(s):
            out[b + i] += x * g
    return out


def bandpass(src, centre, q=2.2):
    """Resonant band-pass (RBJ biquad) whose centre frequency can move per sample (a function of t)."""
    y1 = y2 = x1 = x2 = 0.0
    out = []
    for i, x in enumerate(src):
        f = centre(i / SR)
        w0 = 2 * math.pi * f / SR
        alpha = math.sin(w0) / (2 * q)
        b0, b2 = alpha, -alpha
        a0, a1, a2 = 1 + alpha, -2 * math.cos(w0), 1 - alpha
        y = (b0 * x + b2 * x2 - a1 * y1 - a2 * y2) / a0
        x2, x1, y2, y1 = x1, x, y1, y
        out.append(y)
    return out


def noise(sec):
    return [random.uniform(-1, 1) for _ in range(n(sec))]


def pop(f0, dur=0.11, decay=0.045):
    """A rounded bubble pop: a sine that drops from 1.5x to its note in 20 ms, quick decay, a hint of octave."""
    out, ph = [], 0.0
    for i in range(n(dur)):
        t = i / SR
        f = f0 * (1 + 0.5 * math.exp(-t / 0.007))
        ph += 2 * math.pi * f / SR
        out.append((math.sin(ph) + 0.18 * math.sin(2 * ph)) * math.exp(-t / decay))
    return edges(out, 0.0008)


def bell(f, dur, decay):
    """Soft bell: fundamental plus a quiet inharmonic partial that dies first."""
    out = []
    for i in range(n(dur)):
        t = i / SR
        out.append(math.sin(2 * math.pi * f * t) * math.exp(-t / decay) + 0.22 * math.sin(2 * math.pi * f * 2.76 * t) * math.exp(-t / (decay * 0.3)))
    return edges(out, 0.002, 0.03)


C5, E5, G5, A5, C6, E6, G6 = 523.25, 659.25, 783.99, 880.0, 1046.5, 1318.5, 1568.0

# Whoosh: air moving past (filtered noise, centre sweeping up then easing back), for things travelling across.
d = 0.36
env = [math.sin(math.pi * min(1, (i / SR) / d)) ** 1.6 for i in range(n(d))]
wh = bandpass(noise(d), lambda t: 500 + 2600 * math.sin(math.pi * min(1, t / d) * 0.85), q=1.4)
write('intro-whoosh', edges([x * e for x, e in zip(wh, env)], 0.01, 0.04), -15)

# Pops for things landing, rising through the scale so a stagger sounds like a little run.
for i, f in enumerate([C5, E5, G5, C6], 1):
    write(f'intro-pop-{i}', pop(f), -9)

# Tap: a short wooden tock for a finger press.
tock = [math.sin(2 * math.pi * 1750 * i / SR) * math.exp(-(i / SR) / 0.011) for i in range(n(0.06))]
click = [x * math.exp(-(i / SR) / 0.0015) for i, x in enumerate(noise(0.01))]
write('intro-tap', edges(mix((0, tock, 1), (0, click, 0.35)), 0.0005), -10)

# Scan: a rising shimmer while the video is read (gliding partials with a fast flutter), crescendo then a quick fade.
d = 0.72
sc, ph1, ph2 = [], 0.0, 0.0
for i in range(n(d)):
    t = i / SR
    p = t / d
    f = 420 * (2 ** (2 * p))  # two octaves up
    ph1 += 2 * math.pi * f / SR
    ph2 += 2 * math.pi * f * 1.5 / SR
    flutter = 0.65 + 0.35 * math.sin(2 * math.pi * 22 * t)
    e = (p ** 1.4) * min(1, (1 - p) / 0.12)
    sc.append((math.sin(ph1) + 0.5 * math.sin(ph2)) * flutter * e)
write('intro-scan', edges(sc), -17)

# Snap: pieces locking together (a low thump under a crisp click).
thump, ph = [], 0.0
for i in range(n(0.16)):
    t = i / SR
    ph += 2 * math.pi * (70 + 70 * math.exp(-t / 0.02)) / SR
    thump.append(math.sin(ph) * math.exp(-t / 0.05))
snap_click = [x * math.exp(-(i / SR) / 0.002) for i, x in enumerate(bandpass(noise(0.02), lambda t: 3200, q=1.2))]
write('intro-snap', edges(mix((0, thump, 1), (0, snap_click, 0.9), (0.012, pop(G5, 0.08, 0.03), 0.35)), 0.0005), -8)

# Chime: a bright two-note "done" (E6 then G6), for a finished result.
write('intro-chime', mix((0, bell(E6, 0.7, 0.22), 0.8), (0.09, bell(G6, 0.8, 0.28), 1)), -11)

# Heart: a tiny high blip for the floating hearts on the follow slide.
write('intro-heart', pop(E6, 0.08, 0.03), -16)
print('ok')
