// Firma ad hoc de la app de Mac entera (electron-builder, afterPack).
//
// Sin certificado de Apple, electron-builder no firma el paquete: solo queda la firma del enlazador
// en el ejecutable, que no cubre los recursos. macOS, al abrir una app descargada así, dice que está
// «dañada» y no ofrece «Abrir igualmente». Con la firma ad hoc del paquete completo, macOS la trata
// como de un desarrollador no identificado y se abre desde Privacidad y seguridad.
// Cuando haya Apple Developer ID, esto se sustituye por la firma y la notarización de verdad.
const { execFileSync } = require("node:child_process");
const path = require("node:path");

exports.default = async function firmarAdHoc(contexto) {
  if (contexto.electronPlatformName !== "darwin") return;
  const app = path.join(contexto.appOutDir, `${contexto.packager.appInfo.productFilename}.app`);
  execFileSync("codesign", ["--force", "--deep", "--sign", "-", app], { stdio: "inherit" });
  execFileSync("codesign", ["--verify", "--deep", "--strict", "--verbose=2", app], { stdio: "inherit" });
};
