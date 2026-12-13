export type AuthField = "email" | "password";

export function authError(error: unknown, fallback: string): { text: string; field?: AuthField } {
  const code = error && typeof error === "object" && "code" in error ? error.code : undefined;
  switch (code) {
    case "email_address_invalid":
      return { field: "email", text: "이메일 주소를 확인해 주세요." };
    case "email_address_not_authorized":
      return { field: "email", text: "현재 이 주소로는 인증 메일을 보낼 수 없어요. 서비스 관리자에게 문의해 주세요." };
    case "weak_password":
      return { field: "password", text: "비밀번호가 너무 약해요. 더 길고 추측하기 어려운 비밀번호를 입력해 주세요." };
    case "same_password":
      return { field: "password", text: "기존 비밀번호와 다른 비밀번호를 입력해 주세요." };
    case "invalid_credentials":
      return { text: "이메일 또는 비밀번호가 일치하지 않아요. 다시 확인해 주세요." };
    case "email_not_confirmed":
      return { text: "아직 이메일 인증이 완료되지 않았어요. 가입 확인 메일의 링크를 눌러 주세요." };
    case "over_email_send_rate_limit":
      return { text: "메일 발송 한도에 도달했어요. 잠시 후 다시 시도해 주세요." };
    case "over_request_rate_limit":
      return { text: "요청이 너무 많아요. 잠시 후 다시 시도해 주세요." };
    default:
      return { text: fallback };
  }
}
