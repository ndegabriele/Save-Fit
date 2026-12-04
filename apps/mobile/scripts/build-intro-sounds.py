# Builds the intro slides' extra sounds, in the same family as the workout bleeps (plain sines,
# soft attack, short smooth decay; see /mnt/project-files/save-fit/audio/build-sounds.py).
# The intro otherwise reuses the app's own tick / go / done and the coach's countdown.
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


def sine(f, dur, attack=0.008, decay=0.07):
    n = int(dur * SR)
    return [math.sin(2 * math.pi * f * i / SR) * min(1, (i / SR) / attack) * math.exp(-(i / SR) / decay) * min(1, (n - i) / (0.01 * SR)) for i in range(n)]


def seq(*parts):
    n = max(int(o * SR) + len(s) for o, s in parts)
    out = [0.0] * n
    for o, s in parts:
        for i, x in enumerate(s):
            out[int(o * SR) + i] += x
    return out


# Boop: low and round, for something arriving or settling.
write('intro-boop', sine(523.25, 0.22, decay=0.075), -14)
# Beep: a light touch, for a tap.
write('intro-beep', sine(880, 0.14, attack=0.004, decay=0.04), -16)
# Two-tone up (boop, beep): something saved or ready.
write('intro-ready', seq((0, sine(659.25, 0.2, decay=0.06)), (0.13, sine(987.77, 0.28, decay=0.09))), -14)
print('ok')
