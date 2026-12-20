"""Bake a seamless 12 cm crackling tile. blender -b --factory-startup -P tools/hytta/rind.py"""
from pathlib import Path

import bpy
import numpy as np

# Small bubbles blister the rind. In cross section a larger pocket has a
# browned lip and a brittle, pale crown. All convolutions wrap at both ends.
n = 256
random = np.random.default_rng(712)
freq = np.fft.fftfreq(n)
power = freq[:, None] ** 2 + freq ** 2


def mottling(radius):
    values = np.fft.fft2(random.normal(size=(n, n)))
    band = np.fft.ifft2(values * np.exp(-2 * np.pi**2 * radius**2 * power)).real
    return band / band.std()


pores, bubbles, caramel = mottling(.62), mottling(2.2), mottling(7)
skin = np.maximum(0, bubbles - .54) ** .55
height = .24 * pores + .87 * skin + .48 * caramel
dx, dy = [(np.roll(height, 1, axis) - np.roll(height, -1, axis)) * .48 for axis in (1, 0)]
length = (1 + dx**2 + dy**2)**.5
toast = .45 + .09 * pores + .21 * skin + .13 * caramel - .2 * np.exp(-28*(bubbles-.54)**2)
pixels = np.stack([.5 + .5 * dx / length, .5 + .5 * dy / length, toast, np.ones_like(dx)], axis=-1)
image = bpy.data.images.new("Svor", n, n, alpha=False)
image.colorspace_settings.name = "Non-Color"
image.pixels.foreach_set(np.clip(pixels, 0, 1).astype(np.float32).ravel())
image.file_format = 'PNG'
image.filepath_raw = str(Path(__file__).resolve().parents[2] / "public/hytta/textures/svor.png")
image.save()
