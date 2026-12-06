import { esES as base } from "@clerk/localizations";
type LocalizationResource = typeof base;

// La localización es-ES de Clerk trata de «usted». La marca tutea siempre (voz de Konverso),
// así que aquí se sobrescriben los textos que se ven al entrar y registrarse.
export const clerkEsES: LocalizationResource = {
  ...base,
  formFieldInputPlaceholder__emailAddress: "tu@correo.com",
  formFieldInputPlaceholder__emailAddress_username: "Tu correo o nombre de usuario",
  formFieldInputPlaceholder__password: "Tu contraseña",
  formFieldInputPlaceholder__signUpPassword: "Crea una contraseña",
  formFieldInputPlaceholder__firstName: "Tu nombre",
  formFieldInputPlaceholder__lastName: "Tus apellidos",
  formFieldInputPlaceholder__backupCode: "Tu código de respaldo",
  formFieldInputPlaceholder__phoneNumber: "Tu número de móvil",
  formFieldInputPlaceholder__username: "Tu nombre de usuario",
  signIn: {
    ...base.signIn,
    start: {
      ...base.signIn?.start,
      title: "Entra en tu panel",
      subtitle: "Qué bien verte de nuevo por {{applicationName}}",
      actionText: "¿Aún no tienes cuenta?",
      actionLink: "Crea tu cuenta",
    },
    accountSwitcher: { ...base.signIn?.accountSwitcher, subtitle: "Elige con qué cuenta quieres seguir." },
    emailCode: {
      ...base.signIn?.emailCode,
      title: "Revisa tu correo",
      subtitle: "Te hemos enviado un código de 6 cifras.",
    },
    emailCodeMfa: { ...base.signIn?.emailCodeMfa, title: "Revisa tu correo", formTitle: "Revisa tu correo" },
    emailLink: {
      ...base.signIn?.emailLink,
      title: "Revisa tu correo",
      formSubtitle: "Usa el enlace que te hemos enviado por correo.",
      unusedTab: { ...base.signIn?.emailLink?.unusedTab, title: "Ya puedes cerrar esta pestaña" },
    },
    passkey: { ...base.signIn?.passkey, subtitle: "Usa tu clave de acceso para seguir." },
    password: { ...base.signIn?.password, title: "Escribe tu contraseña" },
    resetPassword: {
      ...base.signIn?.resetPassword,
      requiredMessage: "Por seguridad, tienes que cambiar tu contraseña.",
    },
    alternativeMethods: {
      ...base.signIn?.alternativeMethods,
      getHelp: {
        ...base.signIn?.alternativeMethods?.getHelp,
        content: "Si no consigues entrar, escríbenos y te ayudamos a recuperar el acceso.",
      },
    },
  },
  signUp: {
    ...base.signUp,
    start: {
      ...base.signUp?.start,
      title: "Crea tu cuenta",
      titleCombined: "Crea tu cuenta",
      subtitle: "Gestiona tu tienda desde cualquier ordenador.",
      subtitleCombined: "Gestiona tu tienda desde cualquier ordenador.",
    },
    emailCode: {
      ...base.signUp?.emailCode,
      title: "Confirma tu correo",
      subtitle: "Te hemos enviado un código de 6 cifras.",
      formSubtitle: "Escribe el código que te hemos enviado por correo.",
    },
    emailLink: { ...base.signUp?.emailLink, formSubtitle: "Usa el enlace que te hemos enviado por correo." },
    phoneCode: {
      ...base.signUp?.phoneCode,
      title: "Confirma tu móvil",
      formSubtitle: "Escribe el código que te hemos enviado por SMS.",
    },
  },
};
