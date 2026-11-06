# Reference Data

[VALUES.md](./VALUES.md)가 MVP enum, context, 카테고리, 식사 형태, 맛, 상황, 예산, 특징 값의 기준입니다.

[PERSISTENCE.md](./PERSISTENCE.md)는 guest token hash, Supabase Auth identity, 다중 인스턴스 idempotency와 TTL 정리 계약의 기준입니다.

고정 질문 문구와 선택지는 Backend 설정이 소유합니다. Backend 선택지의 `value`는 가능한 한 이 기준값을 그대로 사용하고, 새 값을 도입할 때는 seed·추천 규칙·API 호환성 영향을 함께 검토합니다.
