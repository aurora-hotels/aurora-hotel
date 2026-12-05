# Historia zmian

Przeznaczenie: co i kiedy zmieniało się w projekcie, w kolejności prac. Szczegóły każdej zmiany są w historii commitów repozytorium, a zadania i ich odbiór w [Jirze](https://zielinskiadis.atlassian.net/jira/software/projects/KAN/list). Opiekun: Adrian Zieliński.

## 11 października 2026 — założenie repozytorium

- Puste repozytorium zespołu w organizacji `aurora-hotels`.

## 2 listopada 2026 — pierwsza pełna wersja aplikacji

- Opis projektu i odnośniki do Jiry.
- Konfiguracja monorepo (serwer Express, interfejs React + Vite, SQLite) i uruchomienie lokalne.
- Konta użytkowników z rolami klient, recepcjonista i administrator; rezerwacje pokoi z kontrolą terminu i ceny.
- Usługi partnerów A (masaże) i B (treningi) oraz vouchery D, z trybem demo.
- Ekrany klienta, recepcji i administratora.
- Testy reguł rezerwacji i integracji, testy w przeglądarce, kontrola w GitHub Actions.

## 16 listopada 2026 — poprawki po przeglądzie

- Usunięte nieużywane zależności.
- Konfiguracja: `TRUST_PROXY`, jeden format `CONFIG_ENCRYPTION_KEY`, kopie zapasowe w Dockerze w osobnym wolumenie.
- Konta: zmiana e-maila wymaga hasła, logowanie nie zdradza istnienia konta, wygasłe sesje i stare klucze ponowień są usuwane.
- Recepcja: zameldowanie dopiero od dnia przyjazdu, pobyt w wycofanym pokoju lub pakiecie można przesunąć, dane kontaktowe da się poprawić mimo usług A/B.
- Historia operacji z czytelnymi nazwami i filtrem dat w czasie warszawskim.

## 16–17 listopada 2026 — dokumentacja w repozytorium

- Dokumentacja przeniesiona z Confluence do katalogu `docs/` i zredagowana: cel i zakres, wymagania, budowa aplikacji, konfiguracja, plan prac, zespół, spotkania W1–W7, testy, materiały.
- Instrukcja API dla innych grup i kontrakty A/B/D.
- Projekt endpointów API (zadanie 2): katalog operacji, macierz uprawnień, karty endpointów i test zgodności dokumentacji z OpenAPI.

## 18–19 listopada 2026 — API wewnętrzne, praca bez D, wdrożenie

- API usług wewnętrznych W-01–W-05 (`/internal/v1`): gotowość, operacje oczekujące, wyjaśnianie operacji, porządkowanie bazy i kopie zapasowe; tokeny usług i polecenie `npm run jobs`.
- Zapis bez sesji i bez klucza zwraca `401 AUTH_REQUIRED`.
- Aplikacja działa bez projektu D: `GET /features` mówi, które połączenia są włączone, a formularze ukrywają vouchery.
- Instrukcja wdrożenia na serwer VPS.

## 21–22 listopada 2026 — wdrożenie

- Aplikacja działa pod adresem https://aurora.adiss.pl.
- Dokumentacja zaktualizowana po wdrożeniu; role zespołu zgodne z arkuszem ról.

## 22 listopada 2026 — prostsze API rezerwacji i opis API

- Rezerwacja wymaga tylko `roomId`, `checkIn`, `checkOut` i `guestNames`. Liczbę gości serwer liczy z listy, więc nie ma już osobnego pola `guests` w żądaniu. Pole `guest` nazywa się teraz `contact` i jest opcjonalne; `expectedTotalMinor` też.
- Zmiana pobytu przyjmuje tylko zmieniane pola, np. sam `checkOut`. `expectedVersion` jest opcjonalnym zabezpieczeniem.
- Z odpowiedzi zniknęły powtórzone pola ceny; cena jest tylko w `pricing`.
- Hotel może mieć najwyżej 100 pokoi; lista pokoi i wyniki wyszukiwania mieszczą się na jednej stronie.
- Opis API pod `/api/docs`: adresy serwerów (ten serwer, produkcja, lokalny), przy każdej operacji kto może ją wywołać, zasady, możliwe błędy oraz przykłady żądań i odpowiedzi z działającej aplikacji.
- Karty endpointów, instrukcja API i wyniki testów zaktualizowane.

## 5 grudnia 2026 — projektowanie uniwersalne i konfiguracja API partnerów

- Strona [projektowanie uniwersalne](projektowanie-uniwersalne.md): definicje (Konwencja ONZ, ustawa o dostępności, Rada Europy, 7 zasad NC State, WCAG 2.1, Polski Akt o Dostępności) i to, jak spełnia je aplikacja, API i dokumentacja.
- Interfejs: kontrast tekstu i pól zgodny z WCAG 2.1 AA, tekst w jednostkach `rem` i nie mniejszy niż 12 px, cele dotyku co najmniej 44 px, wyraźny fokus.
- Ustawienia „Wygląd”: rozmiar tekstu, wysoki kontrast, ograniczone animacje; bez wyboru działają ustawienia systemu.
- Tytuł każdej strony, fokus na nagłówku po zmianie strony, błędy z serwera przy polach formularza i powiązane z nimi dla czytnika ekranu.
- Automatyczny przegląd WCAG 2.1 AA (axe-core) i próby klawiatury w testach w przeglądarce.
- Konfiguracja API partnera: własne ścieżki i metody operacji, logowanie (nagłówek, Bearer, Basic, parametr w adresie), dodatkowe nagłówki, nagłówek z ID operacji, ponowienia odczytu, koperta odpowiedzi, nazwy pól w żądaniu i odpowiedzi oraz stany usług. Podgląd żądania bez wysyłania, eksport i import pliku JSON. Opis: [konfiguracja API partnera](api/konfiguracja-integracji.md).
- Nowe operacje API: eksport konfiguracji (ZT-43) i podgląd żądania (ZT-44).
