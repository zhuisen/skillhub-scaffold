"""Unit tests for worker.utils.filename.sanitize_filename.

镜像 src/lib/safe-path.ts:sanitizeFilename 的行为契约。
"""
from worker.utils.filename import sanitize_filename


def test_plain_ascii_passes():
    assert sanitize_filename('销量汇总') == '销量汇总'
    assert sanitize_filename('Aug2025') == 'Aug2025'
    assert sanitize_filename('a.b-c_d 1') == 'a.b-c_d 1'


def test_path_separator_stripped():
    # Linux 路径
    assert sanitize_filename('/etc/passwd') == 'passwd'
    assert sanitize_filename('../../etc/passwd') == 'passwd'
    # Windows 路径
    assert sanitize_filename(r'..\..\etc\passwd') == 'passwd'
    assert sanitize_filename(r'C:\Users\admin\foo') == 'foo'


def test_dot_only_rejected():
    assert sanitize_filename('') == ''
    assert sanitize_filename('.') == ''
    assert sanitize_filename('..') == ''
    assert sanitize_filename('   ') == ''


def test_unsafe_chars_collapsed():
    assert sanitize_filename('a/b/c') == 'c'  # basename then sanitize
    assert sanitize_filename('foo?bar*baz') == 'foo_bar_baz'
    assert sanitize_filename('日报*2025/.07') == '.07'  # 最后段


def test_control_chars_stripped():
    assert sanitize_filename('foo\x00bar') == 'foo_bar'
    assert sanitize_filename('foo\nbar') == 'foo_bar'


def test_truncation():
    long_name = 'a' * 300
    assert len(sanitize_filename(long_name)) == 200


def test_non_string_returns_empty():
    assert sanitize_filename(None) == ''  # type: ignore[arg-type]
    assert sanitize_filename(123) == ''  # type: ignore[arg-type]
