# Compila la app: genera los archivos de la web en la raíz del repositorio.
set -e
cd "$(dirname "$0")"
OUT=..
npx esbuild src/app.js --bundle --minify --format=esm --target=es2020 --outfile=$OUT/app.js --log-level=warning
cp src/index.html src/manifest.webmanifest $OUT/
sed "s/__VER__/$(date +%s)/" src/sw.js > $OUT/sw.js
cp icons/*.png $OUT/
touch $OUT/.nojekyll
