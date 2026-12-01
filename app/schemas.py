from __future__ import annotations

from datetime import date
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

Priority = Literal["low", "normal", "high"]
Category = Literal["general", "work", "personal", "errands"]


class TodoCreate(BaseModel):
    title: str = Field(..., max_length=160)
    notes: str = Field(default="", max_length=1000)
    priority: Priority = "normal"
    category: Category = "general"
    dueDate: date | None = None

    @field_validator("title")
    @classmethod
    def title_must_not_be_blank(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Title is required and cannot be empty.")
        return cleaned

    @field_validator("notes")
    @classmethod
    def strip_notes(cls, value: str) -> str:
        return value.strip()


class TodoUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    title: str | None = Field(default=None, max_length=160)
    notes: str | None = Field(default=None, max_length=1000)
    completed: bool | None = None
    priority: Priority | None = None
    category: Category | None = None
    dueDate: date | None = None

    @field_validator("title")
    @classmethod
    def title_must_not_be_blank(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Title cannot be empty.")
        return cleaned

    @field_validator("notes")
    @classmethod
    def strip_notes(cls, value: str | None) -> str | None:
        return value.strip() if value is not None else None


class TodoOut(BaseModel):
    id: int
    title: str
    notes: str
    completed: bool
    priority: Priority
    category: Category
    dueDate: str | None
    createdAt: str
    updatedAt: str


class TodoCounts(BaseModel):
    total: int
    active: int
    completed: int


class TodoListResponse(BaseModel):
    todos: list[TodoOut]
    counts: TodoCounts


class TodoItemResponse(BaseModel):
    todo: TodoOut


class ClearCompletedResponse(BaseModel):
    deleted: int
    counts: TodoCounts


class HealthResponse(BaseModel):
    status: str
    framework: str
    database: str
    todoCount: int
    timestamp: str
