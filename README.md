<div align="center">

<img src="src/www/icon.svg" alt="nfqws2-ui" width="112">

# nfqws2-ui

### Веб-интерфейс для nfqws2 на роутерах с OpenWrt и Keenetic

Показывает, почему сайт не открывается, и подбирает рабочую стратегию

<p>
<a href="#установка"><img src="docs/buttons/install.svg" width="398" alt="Установить"></a>
<a href="https://github.com/zemidala/nfqws2-ui/wiki/nfqws2%E2%80%90ui"><img src="docs/buttons/guide.svg" width="398" alt="Инструкция"></a>
</p>
<p>
<a href="https://t.me/nfqws2_ui"><img src="docs/buttons/telegram.svg" width="264" alt="Чат в Telegram"></a>
<a href="https://boosty.to/zemidala"><img src="docs/buttons/boosty.svg" width="264" alt="Поддержать на Boosty"></a>
<a href="https://t.tb.ru/pm_short/5s0wnaXwc8r"><img src="docs/buttons/tbank.svg" width="264" alt="Поддержать в Т-Банке"></a>
</p>

[![Release](https://img.shields.io/github/v/release/zemidala/nfqws2-ui?label=%D0%B2%D0%B5%D1%80%D1%81%D0%B8%D1%8F&color=ff6a14&style=flat-square)](https://github.com/zemidala/nfqws2-ui/releases/latest)
[![License: MIT](https://img.shields.io/badge/%D0%BB%D0%B8%D1%86%D0%B5%D0%BD%D0%B7%D0%B8%D1%8F-MIT-2c2e33?style=flat-square)](LICENSE)

</div>

![Обзор](docs/screenshots/overview.png)

## Что умеет

<table>
<tr>
<td width="50%" align="center"><img src="docs/screenshots/diag.png" alt="Диагноз блокировки"><br><b>Диагноз блокировки</b><br>Находит, чем заблокирован сайт</td>
<td width="50%" align="center"><img src="docs/screenshots/tests.png" alt="Подбор стратегии"><br><b>Подбор стратегии</b><br>Проверяет стратегии на вашем сайте</td>
</tr>
<tr>
<td width="50%" align="center"><img src="docs/screenshots/settings.png" alt="Профили"><br><b>Профили</b><br>Настройка в конструкторе или текстом</td>
<td width="50%" align="center"><img src="docs/screenshots/raw.png" alt="Конфиг целиком"><br><b>Конфиг целиком</b><br>Показывает ошибки до сохранения</td>
</tr>
</table>

- **Мониторинг**: следит за сайтами и пишет в Telegram, если сайт перестал открываться
- **Автоподбор**: сам ищет новую стратегию для сломавшегося сайта
- **Списки**: импорт, подписки по ссылке, поиск повторов
- **Откат**: правки конфига и списков можно отменить

[Все возможности подробно](docs/guide.md#страницы-интерфейса)

## Установка

Сначала поставьте на роутер [nfqws2-keenetic](https://github.com/nfqws/nfqws2-keenetic). Потом выполните по SSH:

```sh
wget -qO- https://github.com/zemidala/nfqws2-ui/releases/latest/download/install.sh | sh
```

Откройте адрес, который напечатает установщик. Обычно это `http://192.168.1.1:8090`.

<table>
<tr>
<td width="50%" valign="top">
<h3>OpenWrt</h3>
<p>Версии 24.10 и 25.12<br>Вход: <b>root</b> и пароль роутера</p>
<p><a href="https://github.com/zemidala/nfqws2-ui/wiki/2.-Установка-на-OpenWrt"><img src="docs/buttons/openwrt.svg" width="200" alt="Как поставить на OpenWrt"></a></p>
<img src="docs/buttons/spacer.svg" width="392" height="1" alt="">
</td>
<td width="50%" valign="top">
<h3>Keenetic</h3>
<p>С установленным Entware<br>Вход: <b>root</b> и пароль от Entware</p>
<p><a href="https://github.com/zemidala/nfqws2-ui/wiki/3.-Установка-на-Keenetic"><img src="docs/buttons/openwrt.svg" width="200" alt="Как поставить на Keenetic"></a></p>
<img src="docs/buttons/spacer.svg" width="392" height="1" alt="">
</td>
</tr>
</table>

[Требования](docs/guide.md#требования), [обновление](docs/guide.md#обновление), [удаление](docs/guide.md#удаление)

## Важно

- Интерфейс работает с правами root. **Не открывайте его в интернет.**
- Тесты на время добавляют свои правила iptables.
- Поддерживается только nfqws2 из пакета nfqws2-keenetic.

[Все ограничения и предупреждения](docs/guide.md#ограничения-и-предупреждения)

> [!IMPORTANT]
> Данный материал подготовлен в научно-технических целях.
> Использование предоставленных материалов в целях, отличных от ознакомления, может являться нарушением действующего законодательства.
> Автор не несёт ответственности за неправомерное использование данного материала.

> [!WARNING]
> **Вы пользуетесь этим интерфейсом на свой страх и риск!**
>
> Автор не несёт ответственности за порчу оборудования и программного обеспечения, проблемы с доступом к роутеру и к интернету.
> Подразумевается, что вы понимаете, что вы делаете.

## Помощь и поддержка

<table>
<tr>
<td width="50%" valign="top">
<h3>Нужна помощь</h3>
<p><a href="https://t.me/nfqws2_ui"><img src="docs/buttons/telegram-small.svg" width="200" alt="Чат в Telegram"></a><br>
<a href="https://github.com/zemidala/nfqws2-ui/discussions"><img src="docs/buttons/discussions.svg" width="200" alt="Обсуждения"></a><br>
<a href="https://github.com/zemidala/nfqws2-ui/issues/new/choose"><img src="docs/buttons/issue.svg" width="200" alt="Сообщить об ошибке"></a></p>
<img src="docs/buttons/spacer.svg" width="392" height="1" alt="">
</td>
<td width="50%" valign="top">
<h3>Поддержать автора</h3>
<p><a href="https://boosty.to/zemidala"><img src="docs/buttons/boosty-small.svg" width="200" alt="Boosty"></a><br>
<a href="https://t.tb.ru/pm_short/5s0wnaXwc8r"><img src="docs/buttons/tbank-small.svg" width="200" alt="Т-Банк"></a></p>
<img src="docs/buttons/spacer.svg" width="392" height="1" alt="">
</td>
</tr>
</table>

Частые вопросы, где что лежит и как собрать самому: [подробная справка](docs/guide.md)

Спасибо [zapret2](https://github.com/bol-van/zapret2), [nfqws2-keenetic](https://github.com/nfqws/nfqws2-keenetic) и [другим проектам](docs/guide.md#благодарности-и-лицензия). Лицензия [MIT](LICENSE).
