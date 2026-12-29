import unittest
from datetime import datetime, timezone

from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app import models
from app.database import Base
from app.utils.pm_ticket_kpi import (
    align_pm_completion_points,
    create_pm_completion_ticket,
    pm_points_for,
    reverse_pm_completion_ticket,
)


class PmTicketKpiTest(unittest.TestCase):
    def setUp(self):
        engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
        Base.metadata.create_all(engine)
        self.db = sessionmaker(bind=engine)()
        self.db.add(
            models.Employee(
                employee_badge_number="B1",
                employee_username="tech1",
                employee_name="Tech One",
                employee_access_level="user",
                employee_password="x",
                employee_active=True,
            )
        )
        self.db.add(
            models.Fixture(
                fixture_name="Bondi Beach_FBT_Mobo_01",
                test_area="FBT_Mobo",
                project_name="Bondi Beach",
            )
        )
        self.db.commit()
        self.employee = self.db.query(models.Employee).one()
        self.fixture = self.db.query(models.Fixture).one()

    def tearDown(self):
        self.db.close()

    def _pm(self, pm_type="biweekly", result="passed"):
        record = models.FixturePMRecord(
            fixture_id=self.fixture.fixture_id,
            pm_type=pm_type,
            overall_result=result,
            checklist_results="[]",
            project_name=self.fixture.project_name,
            test_area=self.fixture.test_area,
            performed_by_employee_id=self.employee.employee_id,
            performed_at=datetime.now(timezone.utc),
        )
        self.db.add(record)
        self.db.commit()
        return record

    def test_points_follow_pm_type(self):
        self.assertEqual(pm_points_for("weekly"), 5)
        self.assertEqual(pm_points_for("biweekly"), 5)
        self.assertEqual(pm_points_for("monthly"), 5)

    def test_completed_pm_creates_one_closed_ticket_and_points(self):
        record = self._pm()
        ticket = create_pm_completion_ticket(self.db, record, self.fixture)
        self.db.commit()
        again = create_pm_completion_ticket(self.db, record, self.fixture)
        self.assertEqual(ticket.ticket_id, again.ticket_id)
        self.assertEqual(ticket.status, "closed")
        self.assertEqual(ticket.ticket_type, "pm")
        self.assertEqual(ticket.pm_id, record.pm_id)
        points = self.db.query(models.TicketPointEvent).filter_by(ticket_id=ticket.ticket_id).all()
        self.assertEqual([row.points for row in points], [5])

    def test_void_takes_pm_points_back(self):
        record = self._pm("monthly")
        ticket = create_pm_completion_ticket(self.db, record, self.fixture)
        self.db.commit()
        reverse_pm_completion_ticket(self.db, record.pm_id, "PM voided")
        self.db.commit()
        self.db.refresh(ticket)
        self.assertEqual(ticket.status, "cancelled")
        total = sum(row.points for row in self.db.query(models.TicketPointEvent).filter_by(ticket_id=ticket.ticket_id))
        self.assertEqual(total, 0)

    def test_old_pm_awards_are_raised_to_five(self):
        record = self._pm("weekly")
        ticket = create_pm_completion_ticket(self.db, record, self.fixture)
        self.db.commit()
        event = self.db.query(models.TicketPointEvent).filter_by(ticket_id=ticket.ticket_id).one()
        event.points = 2
        self.db.commit()
        self.assertEqual(align_pm_completion_points(self.db), 1)
        self.db.commit()
        total = sum(row.points for row in self.db.query(models.TicketPointEvent).filter_by(ticket_id=ticket.ticket_id))
        self.assertEqual(total, 5)


if __name__ == "__main__":
    unittest.main()
