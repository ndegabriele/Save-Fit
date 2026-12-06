# Builds the intro slides' two extra sounds, in the same family as the workout bleeps (plain sines,
# soft attack, short smooth decay; see /mnt/project-files/save-fit/audio/build-sounds.py).
# The intro otherwise uses the app's own done chime, go beep and Samantha's count.
# Nick (2026-12-04): only taps, a celebration and the hearts popping; nothing for things appearing.
# Run: python3 scripts/build-intro-sounds.py assets/sounds
import math, struct, sys, wave

SR = 44100
OUT = sys.argv[1] if len(sys.argv) > 1 else 'assets/sounds'


def write(name, s, db):
    m = max(abs(x) for x in s) or 1
    g = 10 ** (db / 20) / m
    w = wave.open(f'{OUT}/{name}.wav', 'wb')
    w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR)
    w.writeframes(struct.pack('<%dh' % len(s), *[int(round(x * g * 32767)) for x in s]))
    w.close()


def sweep(f0, f1, dur, attack, decay):
    n = int(dur * SR)
    out, ph = [], 0.0
    for i in range(n):
        t = i / SR
        f = f0 + (f1 - f0) * min(1, t / dur)
        ph += 2 * math.pi * f / SR
        out.append(math.sin(ph) * min(1, t / attack) * math.exp(-t / decay) * min(1, (n - i) / (0.004 * SR)))
    return out


# Tap: a short, soft touch, like a key on the phone's keyboard.
write('intro-tap', sweep(1500, 1100, 0.05, 0.001, 0.012), -20)
# Pop: a small bubble, falling in pitch; the hearts each play one.
write('intro-pop', sweep(950, 420, 0.09, 0.002, 0.03), -18)
print('ok')
