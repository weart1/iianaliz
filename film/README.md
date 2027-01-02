# Ролик для первого экрана

Сцена в `film.html`, звук в `snd.py`, готовые файлы в `public/landing/film`. Нужны ffmpeg и python3 с numpy.

1. `node film/rend.mjs ev wide && python3 film/snd.py` собирает звук по событиям сцены
2. `node film/rend.mjs frames wide 0 2850 60` и `node film/rend.mjs frames tall 0 2850 60` рисуют кадры
3. `bash film/enc.sh wide 23 7M` и `bash film/enc.sh tall 22 4M` собирают видео

Посмотреть отдельные моменты: `node film/rend.mjs sheet wide 5 15 24`.

Учебную рекламу `public/demo/creative.webp` рисует `node film/ad.mjs` из корня. Цифры в сцене с рекламой совпадают с примером в `src/engine/demo-creative.ts`.
