<?php

declare(strict_types=1);

namespace App\Tests\Unit\Spreadsheet;

use App\Spreadsheet\CellRef;
use PHPUnit\Framework\TestCase;

final class CellRefTest extends TestCase
{
    public function testConversions(): void
    {
        self::assertSame('T', CellRef::column('T15'));
        self::assertSame(15, CellRef::row('T15'));
        self::assertSame(20, CellRef::columnToNumber('T'));
        self::assertSame(28, CellRef::columnToNumber('AB'));
        self::assertSame('AB', CellRef::numberToColumn(28));
    }
}
