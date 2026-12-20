# Teksturer til Hytta

[Poly Haven](https://polyhaven.com/license) har frigitt alle fire materialene under [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/). Filene i `public/hytta/textures/` er lokale WebP-versjoner av teksturkartene. Spillet trenger ingen forbindelse til Poly Haven.

| Filprefiks | Kilde | Opphav | Bredde per flis i originalen |
| --- | --- | --- | --- |
| `wood` | [Hinoki Planks](https://polyhaven.com/a/hinoki_planks) | Charlotte Baglioni | 1,89 m |
| `floor` | [Wooden Floor 02](https://polyhaven.com/a/wooden_floor_02) | Charlotte Baglioni og Rico Cilliers | 1,94 m |
| `stone` | [Castle Wall Slates](https://polyhaven.com/a/castle_wall_slates) | Rob Tuytel | 2,50 m |
| `wool` | [Poly Wool Herringbone](https://polyhaven.com/a/poly_wool_herringbone) | colormass og Rico Cilliers | 0,27 m |

Trefibrene i begge trematerialene går langs U-aksen. Ullstoffet er en fiskebensvevd blanding av ull og polyester. Bruk sRGB for `_diff` og les `_nor_gl` (OpenGL, +Y) og `_rough` som lineære data. Generer mipkart ved innlasting.

## Konvertering

Last ned JPG-kartene i 1K fra kildene over, unntatt gulvets fargekart som bruker 2K. Bruk `cwebp -m 6` med innstillingene under. Kvalitetstallene følger rekkefølgen i tabellen over.

| Suffiks | Piksler | Kvalitet (`-q`) | Andre valg |
| --- | --- | --- | --- |
| `_diff.webp` | 1024 × 1024, gulv 2048 × 2048 | 82, 79, 82, 82 | `-resize 1024 1024` på ull |
| `_nor_gl.webp` | 1024 × 1024 | 88, 88, 80, 81 | `-sharp_yuv` på alle og `-resize 1024 1024` på ull |
| `_rough.webp` | 512 × 512 | 80 på alle | `-resize 512 512` |

## Julemiddagen

`svor.png` er et egenprodusert detaljkart for 12 cm svor. R og G lagrer normalens X- og Y-komponenter, mens B styrer brunfarge og ruhet. Alle tre leses lineært. Lag kartet på nytt med `blender -b --factory-startup -P tools/hytta/rind.py`. Ytelsesmodus hopper over dette kartet.

Blender-skriptene `jul.py`, `feast.py` og `fireplace.py` baker kontaktskygger i hjørne- eller punktfarger før glTF-eksport. Behold navnene på delene ved ny eksport. Glasset og drikken deler bevegelsesdata, men bare skallet bryter lyset. `fittings.py` lager beslag, gardiner og lamper i lokale koordinater slik at alle vinduer kan dele samme geometri.
