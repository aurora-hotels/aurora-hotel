# Konfiguracja API partnera

Przeznaczenie: jak połączyć hotel z API innej grupy, która ma własne adresy, nazwy pól i sposób logowania, bez zmiany kodu. Opiekunowie: Adrian Zieliński, Andrii Yaremko.

Hotel ma [domyślny kontrakt](integracje.md) z projektami A (masaże), B (treningi) i D (vouchery). Każda grupa pisze jednak własną aplikację i jej API rzadko wygląda dokładnie tak samo. Zamiast przepisywać kod pod każdą grupę, administrator zapisuje przy partnerze **profil połączenia**: co i gdzie wysłać oraz jak odczytać odpowiedź. Pola profilu są opcjonalne; czego nie ustawisz, działa według domyślnego kontraktu.

## Gdzie to ustawić

- **Panel:** „Integracje i API” → przy partnerze odnośnik „Konfiguracja API: adresy, logowanie, pola”. Strona ma sekcje: logowanie, nagłówki i ponowienia, adresy operacji, odpowiedzi i nazwy pól, podgląd oraz plik konfiguracji.
- **API:** pole `profile` w `PATCH /api/v1/admin/integrations/{partner}` (ZT-36). `GET /api/v1/admin/integrations/{partner}` (ZT-35) zwraca zapisany profil, profil po uzupełnieniu domyślnych wartości (`effectiveProfile`) i listę operacji partnera z ich zmiennymi. Szczegóły i przykłady: [karty endpointów](karty-endpointow.md), [OpenAPI](../openapi.yaml).

Adres bazowy (`baseUrl`), tryb, limit czasu i klucz partnera ustawia się jak dotąd w oknie „Ustawienia” przy partnerze.

## Kolejność pracy

1. Poproś grupę o opis jej API: adresy, przykładowe żądania i odpowiedzi, sposób logowania. Klucz odbierz prywatnym kanałem.
2. W „Ustawieniach” wpisz adres bazowy i klucz, zostaw tryb `demo`.
3. W „Konfiguracji API” ustaw różnice względem domyślnego kontraktu.
4. W sekcji „Sprawdź przed zapisaniem” wybierz operację, wklej przykładową odpowiedź grupy i kliknij „Pokaż żądanie i odczyt odpowiedzi”. Podgląd niczego nie wysyła. Pokazuje żądanie (klucz zamaskowany) i mówi, czy po przełożeniu pól odpowiedź pasuje do kontraktu hotelu, a jeśli nie — czego brakuje.
5. Zapisz, przełącz tryb na `real` i kliknij „Testuj” na liście integracji.
6. Wyeksportuj plik JSON i dołącz go do ustaleń z grupą.

## Operacje partnera

Ścieżkę dopisujemy do adresu bazowego. Może zawierać parametry po `?` i zmienne w nawiasach klamrowych; serwer wstawia je zakodowane (`encodeURIComponent`).

| Operacja (`id`)   | Partner | Domyślnie                                                                 | Zmienne w ścieżce                     | Zapis |
| ----------------- | ------- | ------------------------------------------------------------------------- | ------------------------------------- | ----- |
| `health`          | A, B, D | `GET /health`                                                             | —                                     | nie   |
| `offers`          | A, B    | `GET /offers`                                                             | —                                     | nie   |
| `availability`    | A, B    | `GET /availability?offerId={offerId}&startsAt={startsAt}&endsAt={endsAt}` | `{offerId}`, `{startsAt}`, `{endsAt}` | nie   |
| `createBooking`   | A, B    | `POST /bookings`                                                          | `{operationId}`                       | tak   |
| `bookingStatus`   | A, B    | `GET /bookings/{externalId}`                                              | `{externalId}`, `{operationId}`       | nie   |
| `operationStatus` | A, B, D | `GET /operations/{operationId}`                                           | `{operationId}`                       | nie   |
| `cancelBooking`   | A, B    | `POST /bookings/{externalId}/cancel`                                      | `{externalId}`, `{operationId}`       | tak   |
| `voucherCheck`    | D       | `POST /vouchers/check`                                                    | `{reference}`                         | nie   |
| `voucherComplete` | D       | `POST /vouchers/complete`                                                 | `{reference}`, `{operationId}`        | tak   |

Metodę można zmienić na `GET`, `POST`, `PUT`, `PATCH` albo `DELETE`. Przy `GET` i `DELETE` treść żądania nie jest wysyłana, więc potrzebne dane muszą być w ścieżce. Pusta odpowiedź (np. `204`) jest traktowana jak pusty obiekt.

## Pola profilu

| Pole                | Do czego służy                                                                                         | Przykład                                                           |
| ------------------- | ------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------ |
| `auth`              | Jak wysłać klucz partnera (sekcja [Logowanie](#logowanie))                                             | `{"type": "query", "name": "token"}`                               |
| `headers`           | Stałe nagłówki dodawane do każdego żądania; najwyżej 20                                                | `{"X-Group": "C"}`                                                 |
| `idempotencyHeader` | Nagłówek z ID operacji przy zapisach, jeśli partner rozpoznaje ponowienia po nagłówku                  | `"Idempotency-Key"`                                                |
| `retries`           | Ile razy ponowić **odczyt** po przekroczeniu czasu lub niedostępności (0–3, domyślnie 1)               | `2`                                                                |
| `retryDelayMs`      | Przerwa przed ponowieniem (0–5000 ms, domyślnie 0)                                                     | `500`                                                              |
| `endpoints`         | Metoda i ścieżka dla wybranych operacji                                                                | `{"createBooking": {"method": "PUT", "path": "/v2/reservations"}}` |
| `responseEnvelope`  | Gdzie w odpowiedzi są dane, gdy partner opakowuje je w obiekt                                          | `"data"`                                                           |
| `requestFields`     | Pod jaką nazwą wysłać pola hotelu; kropka tworzy obiekt zagnieżdżony; pusta wartość pomija pole        | `{"createBooking": {"offerId": "service.id"}}`                     |
| `requestExtras`     | Stałe pola dopisywane do treści danej operacji                                                         | `{"createBooking": {"source": "aurora-hotel"}}`                    |
| `responseFields`    | Skąd w odpowiedzi wziąć pole hotelu; w listach `items` wskazuje tablicę, a `item.<pole>` pole elementu | `{"offers": {"items": "services", "item.id": "serviceId"}}`        |
| `statusMap`         | Stany usług partnera przełożone na stany hotelu: `confirmed`, `completed`, `cancelled`, `rejected`     | `{"BOOKED": "confirmed"}`                                          |

Pola wysyłane przez hotel i oczekiwane w odpowiedzi są opisane przy każdej operacji w [kontraktach A/B/D](integracje.md).

## Logowanie

| `auth.type` | Co wysyłamy                                                 | Uwagi                                                                                                                         |
| ----------- | ----------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `header`    | Nagłówek `name` (domyślnie `X-API-Key`) z kluczem           | Domyślny sposób                                                                                                               |
| `bearer`    | `Authorization: Bearer <klucz>`                             | Prefiks `Bearer` dodajemy tylko raz                                                                                           |
| `basic`     | `Authorization: Basic …` z `username` i kluczem jako hasłem | Wymaga `username`                                                                                                             |
| `query`     | Parametr `name` (domyślnie `api_key`) w adresie             | Mniej bezpieczne: adres z kluczem może trafić do dzienników serwera partnera. Używaj tylko, gdy partner nie ma innego sposobu |
| `none`      | Nic                                                         | Tylko dla otwartych środowisk testowych                                                                                       |

## Przykład: grupa z innym API

Grupa „A2” udostępnia masaże pod `/api/v2`, opakowuje odpowiedzi w `data`, ma własne nazwy pól i stanów, a token przyjmuje w adresie. Adres bazowy: `https://api.grupa-a2.example/api`.

Zamówienie usługi u grupy A2:

```http
PUT /api/v2/reservations?token=… HTTP/1.1
X-Group: C
Idempotency-Key: 6f1c2a4e-5b7d-4e2f-9a31-0c8d7e6b5a42

{"requestId": "6f1c2a4e-…", "service": {"id": "MAS-60"}, "client": {"name": "Jan Profilowy"},
 "slot": {"from": "2027-06-16T09:00:00.000Z", "to": "2027-06-16T10:00:00.000Z"}, "source": "aurora-hotel"}
```

Odpowiedź grupy:

```json
{
  "data": {
    "ref": "A2-1",
    "state": "BOOKED",
    "period": { "from": "2027-06-16T09:00:00.000Z", "to": "2027-06-16T10:00:00.000Z" },
    "requestId": "6f1c2a4e-…"
  }
}
```

Profil, który to obsługuje (zapisany w panelu albo wysłany w `PATCH`):

```json
{
  "auth": { "type": "query", "name": "token" },
  "headers": { "X-Group": "C" },
  "idempotencyHeader": "Idempotency-Key",
  "responseEnvelope": "data",
  "endpoints": {
    "health": { "path": "/v2/ping" },
    "offers": { "path": "/v2/services" },
    "availability": { "path": "/v2/slots?service={offerId}&from={startsAt}&to={endsAt}" },
    "createBooking": { "method": "PUT", "path": "/v2/reservations" },
    "cancelBooking": { "method": "DELETE", "path": "/v2/reservations/{externalId}" }
  },
  "requestFields": {
    "createBooking": {
      "operationId": "requestId",
      "reservationId": "hotel.reservation",
      "offerId": "service.id",
      "guestName": "client.name",
      "startsAt": "slot.from",
      "endsAt": "slot.to"
    }
  },
  "requestExtras": { "createBooking": { "source": "aurora-hotel" } },
  "responseFields": {
    "health": { "ok": "alive" },
    "offers": {
      "items": "services",
      "item.id": "serviceId",
      "item.name": "title",
      "item.durationMinutes": "minutes"
    },
    "createBooking": {
      "id": "ref",
      "status": "state",
      "startsAt": "period.from",
      "endsAt": "period.to",
      "operationId": "requestId"
    },
    "cancelBooking": {
      "id": "ref",
      "status": "state",
      "startsAt": "period.from",
      "endsAt": "period.to",
      "operationId": "requestId"
    }
  },
  "statusMap": {
    "BOOKED": "confirmed",
    "DONE": "completed",
    "CANCELLED": "cancelled",
    "REFUSED": "rejected"
  }
}
```

Ten sam przykład przechodzi automatyczny test [`backend/tests/integration-profile.test.ts`](../../backend/tests/integration-profile.test.ts): lokalny serwer udaje grupę A2, a hotel pobiera katalog, zamawia usługę metodą `PUT` i anuluje ją metodą `DELETE`.

## Plik konfiguracji

`GET /api/v1/admin/integrations/{partner}/profile` (ZT-43) i przycisk „Eksportuj do pliku JSON” zapisują:

```json
{
  "format": "aurora-integration-profile/1",
  "partner": "A",
  "mode": "real",
  "baseUrl": "https://api.grupa-a2.example/api",
  "timeoutMs": 5000,
  "profile": { "…": "jak wyżej" }
}
```

Plik nie zawiera klucza partnera. Przycisk „Wczytaj plik JSON” wysyła pola poza `format` i `partner` do `PATCH /admin/integrations/{partner}`; zapisany klucz zostaje. Panel odrzuca plik innego partnera.

## Bezpieczeństwo i ograniczenia

- Profil nie może zmienić hosta: ścieżka zaczyna się od jednego `/`, bez `..`, `#` i spacji, a adres bazowy dalej musi być na liście `ALLOWED_PARTNER_HOSTS`.
- Nie można ustawić nagłówków `Host`, `Content-Length`, `Content-Type`, `Transfer-Encoding`, `Connection`, `Cookie` ani `Proxy-Authorization`.
- Zapisów (`createBooking`, `cancelBooking`, `voucherComplete`) serwer nigdy nie ponawia sam, niezależnie od `retries`. Niepewny wynik wyjaśnia się jak dotąd: odświeżeniem w panelu albo zadaniem W-03.
- Zmiana profilu nie zmienia celu operacji rozpoczętych wcześniej: niepewną operację sprawdzamy pod nowymi ścieżkami tego samego serwera. Zmiana adresu bazowego lub trybu w trakcie operacji jest blokowana jak dotąd (`PARTNER_TARGET_CHANGED`).
- Profil zastępuje się w całości. `profile: null` przywraca domyślny kontrakt.
- Profil nie przelicza wartości (np. minut na godziny ani formatu dat). Jeśli grupa ma inny format danych, trzeba go uzgodnić albo dopisać obsługę w kodzie.
